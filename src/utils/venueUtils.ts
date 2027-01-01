import { chairIdFor } from "@shared/types/venue";
import type { Guest, Table, VenueElement } from "../types/seatingChart";

// Pastel colors for venue elements
export const PASTEL_COLORS = [
  "#F2FCE2", // Soft Green
  "#FEF7CD", // Soft Yellow
  "#FEC6A1", // Soft Orange
  "#E5DEFF", // Soft Purple
  "#FFDEE2", // Soft Pink
  "#FDE1D3", // Soft Peach
  "#D3E4FD", // Soft Blue
  "#F1F0FB", // Soft Gray
];

// Helper function to get a random pastel color
export const getRandomPastelColor = (): string => {
  const colorIndex = Math.floor(Math.random() * PASTEL_COLORS.length);
  return PASTEL_COLORS[colorIndex];
};

const VENUE_SPACE_TITLE = "Venue Space";

// The venue space is identified by its exact title, so no other element may use it in any casing
export const isReservedTitle = (title: string): boolean =>
  title.trim().toLowerCase() === VENUE_SPACE_TITLE.toLowerCase();

export const isVenueSpace = (shape: Table | VenueElement): boolean =>
  shape.type === "venue" && shape.title === VENUE_SPACE_TITLE;

export const UNSEATED = {
  tableId: null,
  chairId: null,
  chairIndex: null,
} as const;

export const seatAt = (tableId: string, chairIndex: number) => ({
  tableId,
  chairId: chairIdFor(tableId, chairIndex),
  chairIndex,
});

export const mapGuestsByChair = (guests: Guest[]): Map<string, Guest> => {
  const map = new Map<string, Guest>();
  guests.forEach((guest) => {
    if (guest.tableId && typeof guest.chairIndex === "number") {
      map.set(chairIdFor(guest.tableId, guest.chairIndex), guest);
    }
  });
  return map;
};

// Resolves a chair ID to its seat, or null if the table or chair no longer exists
export const findSeat = (
  shapes: Array<Table | VenueElement>,
  chairId: string,
) => {
  for (const shape of shapes) {
    if (shape.type !== "table") continue;
    for (let i = 0; i < shape.capacity; i++) {
      if (chairIdFor(shape.id, i) === chairId) return seatAt(shape.id, i);
    }
  }
  return null;
};

export const nextFreeSeat = (
  table: Table,
  guestsByChair: Map<string, Guest>,
) => {
  for (let i = 0; i < table.capacity; i++) {
    if (!guestsByChair.has(chairIdFor(table.id, i))) return seatAt(table.id, i);
  }
  return null;
};

// Keys must keep their normal meaning in form fields and never reach the canvas from a dialog
const isFieldOrDialog = (eventTarget: EventTarget | null): boolean => {
  const target = eventTarget as HTMLElement | null;
  return Boolean(
    target?.isContentEditable ||
      ["INPUT", "TEXTAREA", "SELECT"].includes(target?.tagName ?? "") ||
      target?.closest?.('[role="dialog"]'),
  );
};

export const isDeleteShortcut = (
  event: Pick<KeyboardEvent, "key" | "target">,
): boolean =>
  (event.key === "Delete" || event.key === "Backspace") &&
  !isFieldOrDialog(event.target);

// Ctrl/Cmd+Z undoes; Ctrl/Cmd+Shift+Z and Ctrl+Y redo
export const historyShortcut = (
  event: Pick<
    KeyboardEvent,
    "key" | "target" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey"
  >,
): "undo" | "redo" | null => {
  const { ctrlKey, metaKey, shiftKey, altKey } = event;
  if (altKey || !(ctrlKey || metaKey) || isFieldOrDialog(event.target)) {
    return null;
  }
  const key = event.key.toLowerCase(); // Shift and Caps Lock give "Z"
  if (key === "z") return shiftKey ? "redo" : "undo";
  return key === "y" && ctrlKey && !shiftKey ? "redo" : null;
};

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
}

// Keeps a table's transform box square while following the dragged corner's origin
export const squareBox = (oldBox: Box, newBox: Box): Box => {
  const size = Math.max(newBox.width, newBox.height);
  return size < 20 ? oldBox : { ...newBox, width: size, height: size };
};
