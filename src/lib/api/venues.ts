import {
  isEditCredential,
  normalizeVenueData,
  type CreateVenueResponse,
  type Venue,
  type VenueData,
} from "@shared/types/venue";

const API_BASE_URL = "/api"; // Vite proxy will handle this

export interface CreateVenuePayload {
  pin: string;
  venue_data?: VenueData;
}

export interface UpdateVenuePayload {
  pin: string;
  venue_data: VenueData;
  expectedRevision: number;
}

/** A venue request the server answered with an error status. */
export class VenueApiError extends Error {
  status: number;
  /** The server's current venue, sent with a 409. */
  current: Venue | null;

  constructor(message: string, status: number, current: Venue | null = null) {
    super(message);
    this.name = "VenueApiError";
    this.status = status;
    this.current = current;
  }
}

/** True when the server answered that it has no venue for the slug. */
export const isVenueMissing = (error: unknown): boolean =>
  error instanceof VenueApiError &&
  (error.status === 404 || error.status === 400);

const LOCAL_SLUG_PREFIX = "local-";

/** Slug for a venue created while the server was unreachable. */
export const createLocalSlug = (): string =>
  `${LOCAL_SLUG_PREFIX}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

/** True for a venue that only ever existed in this browser. */
export const isLocalSlug = (slug: string): boolean =>
  slug.startsWith(LOCAL_SLUG_PREFIX);

const parseVenue = (body: unknown): Venue | null => {
  const venue = body as Partial<Venue> | null;
  const venue_data = normalizeVenueData(venue?.venue_data);
  if (
    !venue_data ||
    typeof venue?.slug !== "string" ||
    !Number.isInteger(venue.revision)
  )
    return null;
  return { ...(venue as Venue), venue_data };
};

const sendJson = (method: "POST" | "PUT", body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

const readBody = (response: Response): Promise<unknown> =>
  response.json().catch((): null => null); // Proxies answer errors with plain text

const errorFrom = (
  response: Response,
  body: unknown,
  action: string,
): VenueApiError => {
  const message = (body as { message?: unknown } | null)?.message;
  return new VenueApiError(
    typeof message === "string"
      ? message
      : `${action}: ${response.status} ${response.statusText}`,
    response.status,
    response.status === 409 ? parseVenue(body) : null,
  );
};

const requestVenue = async (
  path: string,
  init: RequestInit,
  action: string,
): Promise<Venue> => {
  const response = await fetch(`${API_BASE_URL}${path}`, init);
  const body = await readBody(response);
  if (!response.ok) throw errorFrom(response, body, action);
  const venue = parseVenue(body);
  if (!venue) throw new Error(`${action}: the server sent unreadable data.`);
  return venue;
};

/** Creates a venue protected by the given edit key. */
export const createVenue = (
  payload: CreateVenuePayload,
): Promise<CreateVenueResponse> =>
  requestVenue("/venues", sendJson("POST", payload), "Failed to create venue");

/** Fetches a venue by its slug. */
export const getVenue = async (
  slug: string,
  signal?: AbortSignal,
): Promise<Venue> => {
  if (isLocalSlug(slug)) {
    throw new VenueApiError("Venue not found.", 404);
  }
  return requestVenue(
    `/venues/${encodeURIComponent(slug)}`,
    { signal },
    "Failed to fetch venue",
  );
};

/**
 * Updates a venue if the server still has `expectedRevision`. Otherwise it
 * rejects with a 409 VenueApiError that carries the current venue.
 */
export const updateVenue = (
  slug: string,
  payload: UpdateVenuePayload,
): Promise<Venue> =>
  requestVenue(
    `/venues/${encodeURIComponent(slug)}`,
    sendJson("PUT", payload),
    "Failed to update venue",
  );

/** Checks an edit key or legacy PIN without changing the venue. */
export const validatePinOnServer = async (
  slug: string,
  pin: string,
): Promise<{ success: boolean; message?: string }> => {
  if (!isEditCredential(pin)) {
    throw new Error("Enter a 22-character edit key or a 4-digit PIN.");
  }
  const response = await fetch(
    `${API_BASE_URL}/venues/${encodeURIComponent(slug)}/validate-pin`,
    sendJson("POST", { pin }),
  );
  const body = await readBody(response);
  if (response.ok) {
    return {
      success: (body as { success?: unknown } | null)?.success === true,
    };
  }
  const error = errorFrom(response, body, "Edit key validation failed");
  // Rejected keys are an answer, not a failure; anything else still throws
  if ([400, 403, 404].includes(response.status)) {
    return { success: false, message: error.message };
  }
  throw error;
};
