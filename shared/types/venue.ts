export const MIN_TABLE_CAPACITY = 6;
export const MAX_TABLE_CAPACITY = 12;

/** Seat fields are either all set and consistent, or all null (unassigned). */
export interface Guest {
  id: string;
  firstName: string;
  lastName: string;
  tableId: string | null;
  chairId: string | null;
  chairIndex: number | null; // Zero-based
}

/** Virtual: derived from a table's id and capacity, never stored. */
export interface Chair {
  id: string;
  tableId: string;
  chairIndex: number;
}

export interface Table {
  type: "table";
  id: string;
  number: number;
  x: number;
  y: number;
  radius: number;
  capacity: number;
  draggable?: boolean;
}

export interface VenueElement {
  type: "venue";
  id: string;
  title: string;
  x: number;
  y: number;
  width: number;
  height: number;
  color?: string;
  stroke?: string;
  strokeWidth?: number;
  draggable?: boolean;
}

/**
 * Represents the data structure stored in the venue_data JSONB column
 * and potentially in localStorage.
 */
export interface VenueData {
  shapes: Array<VenueElement | Table>;
  guests: Guest[];
  eventTitle: string;
  tableCounter: number;
}

/**
 * Represents the public venue object returned by API endpoints.
 */
export interface Venue {
  slug: string;
  venue_data: VenueData;
  revision: number;
  created_at: string; // ISO 8601 date string (TIMESTAMPTZ)
  updated_at: string; // ISO 8601 date string (TIMESTAMPTZ)
}

export type CreateVenueResponse = Venue;

/** Edit key of a new venue: nanoid() with 22 characters. Sent as `pin`. */
export const isEditKey = (value: unknown): value is string =>
  typeof value === "string" && /^[A-Za-z0-9_-]{22}$/.test(value);

/** Unlocks an existing venue: an edit key, or the 4-digit PIN of older venues. */
export const isEditCredential = (value: unknown): value is string =>
  isEditKey(value) || (typeof value === "string" && /^\d{4}$/.test(value));

export const chairIdFor = (tableId: string, chairIndex: number): string =>
  `${tableId}---${chairIndex}`;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

// PostgreSQL JSONB rejects NUL characters and unpaired surrogates.
const isText = (value: unknown): value is string =>
  typeof value === "string" && !value.includes("\0") && !/\p{Cs}/u.test(value);

const isId = (value: unknown): value is string =>
  isText(value) && value.trim() !== "";

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

const isPositive = (value: unknown): value is number =>
  isFiniteNumber(value) && value > 0;

const isPositiveInteger = (value: unknown): value is number =>
  isPositive(value) && Number.isSafeInteger(value);

const normalizeShape = (value: unknown): VenueElement | Table | null => {
  if (!isRecord(value)) return null;
  const { type, id, x, y, draggable } = value;
  if (!isId(id) || !isFiniteNumber(x) || !isFiniteNumber(y)) return null;
  if (draggable !== undefined && typeof draggable !== "boolean") return null;
  const dragProps = typeof draggable === "boolean" ? { draggable } : {};

  if (type === "table") {
    const { number, radius, capacity } = value;
    if (
      !isPositiveInteger(number) ||
      !isPositive(radius) ||
      !isPositiveInteger(capacity) ||
      capacity < MIN_TABLE_CAPACITY ||
      capacity > MAX_TABLE_CAPACITY
    )
      return null;
    return { type, id, number, x, y, radius, capacity, ...dragProps };
  }

  if (type === "venue") {
    const { title, width, height, color, stroke, strokeWidth } = value;
    if (!isText(title) || !isPositive(width) || !isPositive(height))
      return null;
    if (color !== undefined && !isText(color)) return null;
    if (stroke !== undefined && !isText(stroke)) return null;
    if (
      strokeWidth !== undefined &&
      (!isFiniteNumber(strokeWidth) || strokeWidth < 0)
    )
      return null;
    return {
      type,
      id,
      title,
      x,
      y,
      width,
      height,
      ...(typeof color === "string" ? { color } : {}),
      ...(typeof stroke === "string" ? { stroke } : {}),
      ...(typeof strokeWidth === "number" ? { strokeWidth } : {}),
      ...dragProps,
    };
  }

  return null;
};

type Seat = Pick<Guest, "tableId" | "chairId" | "chairIndex">;

const UNSEATED: Seat = { tableId: null, chairId: null, chairIndex: null };

const emptyToNull = (value: unknown): unknown =>
  value === undefined || value === "" ? null : value;

/** Fills in seat fields missing from legacy guests; null when they conflict. */
const resolveSeat = (guest: Record<string, unknown>): Seat | null => {
  const chairId = emptyToNull(guest.chairId);
  let tableId = emptyToNull(guest.tableId);
  let chairIndex = emptyToNull(guest.chairIndex);

  if (chairId !== null) {
    const match =
      typeof chairId === "string" ? /^(.+)---(\d+)$/s.exec(chairId) : null;
    if (!match) return null;
    tableId ??= match[1];
    chairIndex ??= Number(match[2]);
  }
  if (tableId === null && chairIndex === null) return UNSEATED;
  if (
    typeof tableId !== "string" ||
    typeof chairIndex !== "number" ||
    !Number.isInteger(chairIndex) ||
    chairIndex < 0
  )
    return null;

  const expectedChairId = chairIdFor(tableId, chairIndex);
  if (chairId !== null && chairId !== expectedChairId) return null;
  return { tableId, chairId: expectedChairId, chairIndex };
};

const parseVenueData = (
  input: unknown,
  unseatInvalid: boolean,
): VenueData | null => {
  if (!isRecord(input)) return null;
  const { eventTitle, tableCounter } = input;
  if (
    !Array.isArray(input.shapes) ||
    !Array.isArray(input.guests) ||
    !isText(eventTitle) ||
    !isPositiveInteger(tableCounter)
  )
    return null;

  const canvasIds: string[] = []; // Shape IDs and virtual chair IDs
  const freeChairIds = new Set<string>();
  const shapes: VenueData["shapes"] = [];
  for (const rawShape of input.shapes) {
    const shape = normalizeShape(rawShape);
    if (!shape) return null;
    canvasIds.push(shape.id);
    if (shape.type === "table") {
      for (let index = 0; index < shape.capacity; index++) {
        const chairId = chairIdFor(shape.id, index);
        canvasIds.push(chairId);
        freeChairIds.add(chairId);
      }
    }
    shapes.push(shape);
  }
  if (new Set(canvasIds).size !== canvasIds.length) return null;

  const guestIds = new Set<string>();
  const guests: Guest[] = [];
  for (const rawGuest of input.guests) {
    if (!isRecord(rawGuest)) return null;
    const { id, firstName, lastName } = rawGuest;
    if (!isId(id) || !isText(firstName) || !isText(lastName)) return null;
    if (guestIds.has(id)) return null;
    guestIds.add(id);

    let seat = resolveSeat(rawGuest);
    // delete() is false for an unknown chair and for one already taken.
    if (
      !seat ||
      (seat.chairId !== null && !freeChairIds.delete(seat.chairId))
    ) {
      if (!unseatInvalid) return null;
      seat = UNSEATED;
    }
    guests.push({ id, firstName, lastName, ...seat });
  }

  return { shapes, guests, eventTitle, tableCounter };
};

/** Strictly validates venue data; returns null for anything invalid. */
export const normalizeVenueData = (input: unknown): VenueData | null =>
  parseVenueData(input, false);

/**
 * For data saved before validation existed: deleting or shrinking a table used
 * to leave guests on missing chairs. Keeps those guests, but unassigned.
 */
export const recoverLegacyVenueData = (input: unknown): VenueData | null =>
  parseVenueData(input, true);
