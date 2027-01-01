import { normalizeVenueData, type VenueData } from "@shared/types/venue";
import type { Guest } from "../types/seatingChart";
import { UNSEATED } from "./venueUtils";

/** The server's JSON body limit ("1mb"). */
export const MAX_REQUEST_BYTES = 1_048_576;

export const TOO_LARGE_ERROR =
  "This import is too large to save: a venue can hold up to 1 MB. Import fewer guests.";

// Quotes around the whole name are removed; quotes inside it, as in Ann "Annie" Lee, are kept
const decodeName = (field: string): string => {
  const name = field.trim();
  return /^"[^"]*(?:""[^"]*)*"$/.test(name)
    ? name.slice(1, -1).replace(/""/g, '"').trim()
    : name;
};

/** Reads names separated by commas or line breaks outside double quotes. */
export const parseGuestNames = (
  text: string,
): { names: string[]; error: string | null } => {
  const rows: string[][] = [[]];
  let field = "";
  let line = 1;
  let openQuoteLine = 0; // 0 outside quotes
  const endField = () => {
    rows[rows.length - 1].push(decodeName(field));
    field = "";
  };

  for (const char of text) {
    if (char === '"') openQuoteLine = openQuoteLine ? 0 : line;
    const isBreak = char === "\n";
    if (isBreak) line++;
    if (openQuoteLine || (!isBreak && char !== ",")) {
      field += char;
    } else {
      endField();
      if (isBreak) rows.push([]);
    }
  }
  if (openQuoteLine) {
    return {
      names: [],
      error: `The double quote on line ${openQuoteLine} is never closed. Add the missing quote or remove it.`,
    };
  }
  endField();

  const filled = rows
    .map((row) => row.filter((name) => name !== ""))
    .filter((row) => row.length > 0);
  const [first] = filled;
  if (first?.length === 1 && /^(name|guest)$/i.test(first[0])) filled.shift();
  return { names: filled.flat(), error: null };
};

const saveError = (data: VenueData, guests: Guest[]): string | null => {
  const venue_data = { ...data, guests: [...data.guests, ...guests] };
  if (!normalizeVenueData(venue_data)) {
    const index = guests.findIndex(
      (guest) => !normalizeVenueData({ ...data, shapes: [], guests: [guest] }),
    );
    return index < 0
      ? "These guests cannot be added to this venue."
      : `Name ${index + 1} contains a character that cannot be saved. Retype or remove that name.`;
  }
  // The largest request that could carry this venue
  const body = JSON.stringify({
    venue_data,
    pin: "x".repeat(22),
    expectedRevision: Number.MAX_SAFE_INTEGER,
  });
  return new TextEncoder().encode(body).length > MAX_REQUEST_BYTES
    ? TOO_LARGE_ERROR
    : null;
};

/** Turns text into unseated guests, or explains why the whole batch cannot be saved. */
export const planGuestImport = (
  text: string,
  data: VenueData,
  newGuestId: () => string,
): { guests: Guest[]; error: string | null } => {
  const { names, error } = parseGuestNames(text);
  const guests = names.map((firstName) => ({
    id: newGuestId(),
    firstName,
    lastName: "",
    ...UNSEATED,
  }));
  return {
    guests,
    error: error ?? (guests.length > 0 ? saveError(data, guests) : null),
  };
};
