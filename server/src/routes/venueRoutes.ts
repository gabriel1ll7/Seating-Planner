import { Router } from "express";
import type { Request, Response } from "express";
import { customAlphabet } from "nanoid";
import bcrypt from "bcryptjs";
import rateLimit from "express-rate-limit";
import db from "../db.js";
import asyncHandler from "../utils/asyncHandler.js";
import {
  isEditCredential,
  isEditKey,
  normalizeVenueData,
  recoverLegacyVenueData,
} from "../../../shared/types/venue.js";
import type { VenueData } from "../../../shared/types/venue.js";

// Public columns only: hashed_pin must never be part of a response
interface VenueRow {
  slug: string;
  venue_data: unknown;
  revision: number;
  created_at: Date;
  updated_at: Date;
}
const PUBLIC_COLUMNS = "slug, venue_data, revision, created_at, updated_at";

const router = Router();

// Length of 10 should provide ample uniqueness (36^10 combinations)
const nanoid = customAlphabet("abcdefghijklmnopqrstuvwxyz0123456789", 10);

const MAX_SLUG_RETRIES = 5;
const INVALID_CREDENTIAL =
  "pin must be a 22-character edit key or a 4-digit PIN.";
const MAX_REVISION = 2_147_483_647; // PostgreSQL INTEGER

// Also matches "animal-furniture-123" slugs of venues created by older clients
const isSlug = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length <= 64 &&
  /^[a-z0-9]{10}$|^[a-z]+-[a-z]+-\d{3}$/.test(value);

const isRevision = (value: unknown): value is number =>
  typeof value === "number" &&
  Number.isInteger(value) &&
  value >= 1 &&
  value <= MAX_REVISION;

const createLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: {
    message: "Too many venues created, please try again after 15 minutes.",
  },
  standardHeaders: true,
  legacyHeaders: false,
});

// Shared by every route that checks a PIN; only failed PINs (403) count
const pinLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  skipSuccessfulRequests: true,
  requestWasSuccessful: (_req, res) => res.statusCode !== 403,
  message: {
    message: "Too many failed PIN attempts, please try again after 15 minutes.",
  },
  standardHeaders: true,
  legacyHeaders: false,
});

const toPublicVenue = (row: VenueRow) => {
  const venue_data =
    normalizeVenueData(row.venue_data) ?? recoverLegacyVenueData(row.venue_data);
  if (!venue_data) {
    throw new Error(`Stored venue data is invalid for slug '${row.slug}'.`);
  }
  return {
    slug: row.slug,
    venue_data,
    revision: row.revision,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
};

const findVenue = async (slug: string): Promise<VenueRow | undefined> => {
  const result = await db.query<VenueRow>(
    `SELECT ${PUBLIC_COLUMNS} FROM venues WHERE slug = $1`,
    [slug],
  );
  return result.rows[0];
};

/**
 * Checks the PIN without writing anything. Sends the error response and
 * returns false when access is refused.
 */
const authorizePin = async (
  slug: string,
  pin: string,
  res: Response,
): Promise<boolean> => {
  const result = await db.query<{ hashed_pin: string | null }>(
    "SELECT hashed_pin FROM venues WHERE slug = $1",
    [slug],
  );
  if (result.rows.length === 0) {
    res.status(404).json({ message: "Venue not found." });
    return false;
  }
  const { hashed_pin } = result.rows[0];
  if (!hashed_pin) {
    res.status(403).json({ message: "No PIN set for this venue." });
    return false;
  }
  if (!(await bcrypt.compare(pin, hashed_pin))) {
    res.status(403).json({ message: "Invalid PIN." });
    return false;
  }
  return true;
};

/**
 * POST /api/venues
 * Creates a venue with a unique slug, protected by a 22-character edit key.
 */
router.post(
  "/",
  createLimiter,
  asyncHandler(async (req: Request, res: Response) => {
    const { pin, venue_data } = req.body ?? {};
    if (!isEditKey(pin)) {
      res.status(400).json({ message: "pin must be a 22-character edit key." });
      return;
    }
    const initialVenueData: VenueData | null =
      venue_data === undefined
        ? { shapes: [], guests: [], eventTitle: "My Event", tableCounter: 1 }
        : normalizeVenueData(venue_data);
    if (!initialVenueData) {
      res.status(400).json({ message: "Invalid venue_data." });
      return;
    }

    const hashedPin = await bcrypt.hash(pin, 10);

    for (let attempt = 1; attempt <= MAX_SLUG_RETRIES; attempt++) {
      try {
        const result = await db.query<VenueRow>(
          `INSERT INTO venues (slug, venue_data, hashed_pin) VALUES ($1, $2, $3) RETURNING ${PUBLIC_COLUMNS}`,
          [nanoid(), initialVenueData, hashedPin],
        );
        res.status(201).json(toPublicVenue(result.rows[0]));
        return;
      } catch (error: unknown) {
        const isSlugCollision =
          error instanceof Error && "code" in error && error.code === "23505";
        if (!isSlugCollision) throw error;
        console.warn(`Slug collision. Attempt ${attempt}/${MAX_SLUG_RETRIES}.`);
      }
    }
    throw new Error(
      "Failed to generate unique identifier for venue after multiple attempts.",
    );
  }),
);

/**
 * GET /api/venues/:slug
 * Retrieves a specific venue by its slug.
 */
router.get(
  "/:slug",
  asyncHandler(async (req: Request, res: Response) => {
    const { slug } = req.params;
    if (!isSlug(slug)) {
      res.status(400).json({ message: "Invalid slug format." });
      return;
    }

    const venue = await findVenue(slug);
    if (!venue) {
      res.status(404).json({ message: "Venue not found." });
      return;
    }
    res.status(200).json(toPublicVenue(venue));
  }),
);

/**
 * PUT /api/venues/:slug
 * Updates an existing venue if the caller has its current revision.
 * Never creates a venue and never sets or changes a PIN.
 */
router.put(
  "/:slug",
  pinLimiter,
  asyncHandler(async (req: Request, res: Response) => {
    const { slug } = req.params;
    const { venue_data, pin, expectedRevision, revision } = req.body ?? {};
    if (!isSlug(slug)) {
      res.status(400).json({ message: "Invalid slug format." });
      return;
    }
    if (!isEditCredential(pin)) {
      res.status(400).json({ message: INVALID_CREDENTIAL });
      return;
    }
    const currentRevision = expectedRevision ?? revision;
    if (!isRevision(currentRevision)) {
      res
        .status(400)
        .json({ message: "expectedRevision must be a positive integer." });
      return;
    }
    const venueData = normalizeVenueData(venue_data);
    if (!venueData) {
      res.status(400).json({ message: "Invalid venue_data." });
      return;
    }

    if (!(await authorizePin(slug, pin, res))) return;

    // The revision condition makes concurrent saves safe: only one can match
    const result = await db.query<VenueRow>(
      `UPDATE venues SET venue_data = $1, revision = revision + 1, updated_at = NOW()
       WHERE slug = $2 AND revision = $3
       RETURNING ${PUBLIC_COLUMNS}`,
      [venueData, slug, currentRevision],
    );
    if (result.rows.length > 0) {
      res.status(200).json(toPublicVenue(result.rows[0]));
      return;
    }

    const current = await findVenue(slug);
    if (!current) {
      res.status(404).json({ message: "Venue not found." });
      return;
    }
    res.status(409).json(toPublicVenue(current));
  }),
);

/**
 * POST /api/venues/:slug/validate-pin
 * Validates a PIN for a given venue slug. Read-only.
 */
router.post(
  "/:slug/validate-pin",
  pinLimiter,
  asyncHandler(async (req: Request, res: Response) => {
    const { slug } = req.params;
    const { pin } = req.body ?? {};
    if (!isSlug(slug)) {
      res.status(400).json({ message: "Invalid slug format." });
      return;
    }
    if (!isEditCredential(pin)) {
      res.status(400).json({ message: INVALID_CREDENTIAL });
      return;
    }

    if (await authorizePin(slug, pin, res)) {
      res.status(200).json({ success: true });
    }
  }),
);

export default router;
