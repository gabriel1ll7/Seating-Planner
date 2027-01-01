import { atom } from "jotai";
import { splitAtom, atomWithReset } from "jotai/utils";
import { nanoid } from "nanoid";
import { Table, VenueElement, Guest } from "../types/seatingChart";
import {
  MAX_TABLE_CAPACITY,
  MIN_TABLE_CAPACITY,
  type VenueData,
} from "@shared/types/venue"; // Import shared type
import {
  UNSEATED,
  findSeat,
  isReservedTitle,
  isVenueSpace,
  mapGuestsByChair,
  nextFreeSeat,
} from "../utils/venueUtils";
import { planGuestImport } from "../utils/guestImport";

// Define Shape union type and export it
export type Shape = VenueElement | Table;

// --- Standard Atoms (No Longer Persisted Automatically) ---

// Base atom to store all shapes (venue elements and tables)
const baseShapesAtom = atom<Shape[]>([]);
export { baseShapesAtom };

// Atom containing derived atoms for each shape
export const shapeAtomsAtom = splitAtom(baseShapesAtom);

// `null as` because without strictNullChecks atom<T>(null) is typed as a read-only atom
// Atom to store the currently selected shape ID
export const selectedShapeIdAtom = atom(null as string | null);

// Atom to store the currently hovered guest ID
export const hoveredGuestIdAtom = atom(null as string | null);

// Atom to store the currently hovered table ID
export const hoveredTableIdAtom = atom(null as string | null);

// Atom to store the dragging state
export const isDraggingAtom = atom<boolean>(false);

// Atom to store the panning state
export const isPanningAtom = atom<boolean>(false);

// Atom to store the stage scale
export const stageScaleAtom = atom<number>(1);

// Atom to track if the venue space shape is locked
export const venueSpaceLockedAtom = atom<boolean>(false);

// Atom to store all guests
export const guestsAtom = atom<Guest[]>([]);

// Atom to calculate the total number of guests
export const totalGuestsAtom = atom((get) => get(guestsAtom).length);

// Atom containing derived atoms for each guest
export const guestAtomsAtom = splitAtom(guestsAtom);

// Atom to keep track of the next table number
export const tableCounterAtom = atom<number>(1);

// Atom to store the event title
export const eventTitleAtom = atom<string>("My Event");

// --- PIN and Edit Mode Atoms ---
// Reverted to simple primitive atom definitions
export const editModeAtom = atom<boolean>(false);
export const venuePinAtom = atom(null as string | null);
export const pinEntryAtom = atom<string>("");

// Atom for reseting atoms to initial value (if needed, check usage)
// If handleReset in SeatingChartApp just sets defaults, atomWithReset might be removable too
// export const resettableGuestsAtom = atomWithReset<Guest[]>([]);

// --- Transient Atoms (Not persisted) ---

// Atom to manage the state of the guest assignment modal
export const modalStateAtom = atom<{
  isOpen: boolean;
  chairId: string | null;
  guestId: string | null;
}>({ isOpen: false, chairId: null, guestId: null });

// Atom for the rename element modal state
export const renameModalStateAtom = atom<{
  isOpen: boolean;
  elementId: string | null;
  currentTitle: string | null;
}>({ isOpen: false, elementId: null, currentTitle: null });

// --- Derived Atoms ---

// Derived atom that combines all relevant state into a single VenueData object
// This will be watched by the persistence logic
export const venueDataAtom = atom<VenueData>(
  (get) => ({
    shapes: get(baseShapesAtom),
    guests: get(guestsAtom),
    eventTitle: get(eventTitleAtom),
    tableCounter: get(tableCounterAtom),
    // Add other state properties here if they should be persisted
    // e.g., venueSpaceLocked: get(venueSpaceLockedAtom)
  }),
  // Note: This derived atom is read-only in the sense that you don't 'set' it directly.
  // You modify the base atoms (baseShapesAtom, guestsAtom, etc.) and this atom's value updates.
);

// --- Undo History ---
const HISTORY_LIMIT = 50;

interface EditHistory {
  past: VenueData[];
  /** Last state the history knows, so undo and redo are not recorded as edits. */
  present: VenueData;
  future: VenueData[];
}

export const historyAtom = atom({
  past: [],
  present: null,
  future: [],
} as EditHistory);

export const canUndoAtom = atom(
  (get) => get(editModeAtom) && get(historyAtom).past.length > 0,
);
export const canRedoAtom = atom(
  (get) => get(editModeAtom) && get(historyAtom).future.length > 0,
);

// One write, so subscribers never see a mix of two states
const showVenueDataAtom = atom(null, (_get, set, data: VenueData) => {
  set(baseShapesAtom, data.shapes);
  set(guestsAtom, data.guests);
  set(eventTitleAtom, data.eventTitle);
  set(tableCounterAtom, data.tableCounter);
  set(selectedShapeIdAtom, null);
  set(hoveredGuestIdAtom, null);
  set(hoveredTableIdAtom, null);
  set(isDraggingAtom, false);
  set(isPanningAtom, false);
  set(modalStateAtom, { isOpen: false, chairId: null, guestId: null });
  set(renameModalStateAtom, {
    isOpen: false,
    elementId: null,
    currentTitle: null,
  });
});

// Shows data that is not a user edit, which makes the old history meaningless
export const replaceVenueAtom = atom(null, (_get, set, data: VenueData) => {
  set(showVenueDataAtom, data);
  set(historyAtom, { past: [], present: data, future: [] });
});

// Records the current state after a user edit. Writes that change nothing add no step.
export const recordEditAtom = atom(null, (get, set) => {
  const { past, present, future } = get(historyAtom);
  const data = get(venueDataAtom);
  const isUnchanged = JSON.stringify(present) === JSON.stringify(data);
  set(
    historyAtom,
    isUnchanged
      ? { past, present: data, future }
      : {
          past: [...past, present].slice(-HISTORY_LIMIT),
          present: data,
          future: [],
        },
  );
});

// Both return whether anything was restored
export const undoAtom = atom(null, (get, set): boolean => {
  if (!get(canUndoAtom)) return false;
  const { past, present, future } = get(historyAtom);
  const data = past[past.length - 1];
  set(showVenueDataAtom, data);
  set(historyAtom, {
    past: past.slice(0, -1),
    present: data,
    future: [present, ...future],
  });
  return true;
});

export const redoAtom = atom(null, (get, set): boolean => {
  if (!get(canRedoAtom)) return false;
  const { past, present, future } = get(historyAtom);
  const [data, ...rest] = future;
  set(showVenueDataAtom, data);
  set(historyAtom, { past: [...past, present], present: data, future: rest });
  return true;
});

// Atom for only Venue Space elements (should typically be just one)
export const venueSpaceShapeAtomsAtom = atom((get) =>
  get(shapeAtomsAtom).filter((shapeAtom) => {
    const shape = get(shapeAtom);
    return isVenueSpace(shape);
  }),
);

// Atom for all other shapes (non-Venue Space)
export const otherShapeAtomsAtom = atom((get) =>
  get(shapeAtomsAtom).filter((shapeAtom) => {
    const shape = get(shapeAtom);
    return !isVenueSpace(shape);
  }),
);

// Guests keyed by chair ID, shared by every table and chair
export const guestsByChairAtom = atom((get) =>
  mapGuestsByChair(get(guestsAtom)),
);

// Text typed in the guest list search
export const guestSearchAtom = atom("");

// IDs of guests whose full name or "Table N" contains the search text, or null without a search
export const guestSearchMatchesAtom = atom((get): Set<string> | null => {
  const query = get(guestSearchAtom).trim().toLowerCase();
  if (!query) return null;
  const tableLabels = new Map<string, string>();
  for (const shape of get(baseShapesAtom)) {
    if (shape.type === "table") {
      tableLabels.set(shape.id, `table ${shape.number}`);
    }
  }
  return new Set(
    get(guestsAtom)
      .filter(
        (g) =>
          `${g.firstName} ${g.lastName}`.toLowerCase().includes(query) ||
          tableLabels.get(g.tableId)?.includes(query),
      )
      .map((g) => g.id),
  );
});

// --- Editor Actions ---
// Each action validates against current state and writes shapes and guests in one store update.

export type EditResult =
  | "ok"
  | "view-only"
  | "stale" // The guest, table, chair or element no longer exists
  | "occupied"
  | "full"
  | "reserved";

// Adds a table with the next number. Returns null in view-only mode.
export const addTableAtom = atom(null, (get, set): Table | null => {
  if (!get(editModeAtom)) return null;
  const number = get(tableCounterAtom);
  const table: Table = {
    id: `table-${Date.now()}-${nanoid(4)}`,
    type: "table",
    number,
    x: 200 + Math.random() * 200,
    y: 150 + Math.random() * 150,
    radius: 60,
    capacity: 8,
  };
  set(baseShapesAtom, (prev) => [...prev, table]);
  set(tableCounterAtom, number + 1);
  return table;
});

export const newGuestId = () =>
  `guest-${Date.now()}-${Math.random().toString(16).slice(2)}`;

// Deletes the selected shape and unseats its guests. Returns whether anything was deleted.
export const deleteSelectedShapeAtom = atom(null, (get, set): boolean => {
  const shapes = get(baseShapesAtom);
  const shape = shapes.find((s) => s.id === get(selectedShapeIdAtom));
  if (!shape || !get(editModeAtom)) return false;
  if (isVenueSpace(shape) && get(venueSpaceLockedAtom)) return false;

  set(
    baseShapesAtom,
    shapes.filter((s) => s !== shape),
  );
  if (get(guestsAtom).some((g) => g.tableId === shape.id)) {
    set(guestsAtom, (prev) =>
      prev.map((g) => (g.tableId === shape.id ? { ...g, ...UNSEATED } : g)),
    );
  }
  set(selectedShapeIdAtom, null);
  return true;
});

// Adds or removes one chair. Returns the guests unseated because their chair was removed.
export const changeTableCapacityAtom = atom(
  null,
  (get, set, tableId: string, change: 1 | -1): Guest[] => {
    const table = get(baseShapesAtom).find((s) => s.id === tableId);
    if (!get(editModeAtom) || table?.type !== "table") return [];
    const capacity = table.capacity + change;
    if (capacity < MIN_TABLE_CAPACITY || capacity > MAX_TABLE_CAPACITY) {
      return [];
    }

    set(baseShapesAtom, (prev) =>
      prev.map((s) => (s === table ? { ...table, capacity } : s)),
    );
    const displaced = get(guestsAtom).filter(
      (g) => g.tableId === tableId && g.chairIndex >= capacity,
    );
    if (displaced.length > 0) {
      set(guestsAtom, (prev) =>
        prev.map((g) => (displaced.includes(g) ? { ...g, ...UNSEATED } : g)),
      );
    }
    return displaced;
  },
);

// Names the guest in a chair: edits guestId if given, otherwise seats a new guest there.
export const saveChairGuestAtom = atom(
  null,
  (
    get,
    set,
    {
      chairId,
      guestId,
      firstName,
      lastName,
    }: {
      chairId: string;
      guestId: string | null;
      firstName: string;
      lastName: string;
    },
  ): EditResult => {
    if (!get(editModeAtom)) return "view-only";
    const seat = findSeat(get(baseShapesAtom), chairId);
    if (!seat) return "stale";
    const occupant = get(guestsByChairAtom).get(chairId);
    if (occupant && occupant.id !== guestId) return "occupied";
    if (guestId && !occupant) return "stale";

    set(guestsAtom, (prev) =>
      occupant
        ? prev.map((g) =>
            g === occupant ? { ...g, firstName, lastName, ...seat } : g,
          )
        : [...prev, { id: newGuestId(), firstName, lastName, ...seat }],
    );
    return "ok";
  },
);

// Adds a guest to a table's next free chair, or unseated when tableId is null.
export const addGuestAtom = atom(
  null,
  (get, set, firstName: string, tableId: string | null): EditResult => {
    if (!get(editModeAtom)) return "view-only";
    let seat: Pick<Guest, "tableId" | "chairId" | "chairIndex"> = UNSEATED;
    if (tableId !== null) {
      const table = get(baseShapesAtom).find((s) => s.id === tableId);
      if (table?.type !== "table") return "stale";
      seat = nextFreeSeat(table, get(guestsByChairAtom));
      if (!seat) return "full";
    }

    set(guestsAtom, (prev) => [
      ...prev,
      { id: newGuestId(), firstName, lastName: "", ...seat },
    ]);
    return "ok";
  },
);

// Adds every guest named in the text, unseated and in one write, or none if there is an error.
export const importGuestsAtom = atom(
  null,
  (get, set, text: string): { added: number; error: string | null } => {
    if (!get(editModeAtom)) {
      return {
        added: 0,
        error: "Cannot import guests while in view-only mode.",
      };
    }
    const { guests, error } = planGuestImport(
      text,
      get(venueDataAtom),
      newGuestId,
    );
    if (error) return { added: 0, error };
    if (guests.length === 0) return { added: 0, error: "No names found." };
    set(guestsAtom, (prev) => [...prev, ...guests]);
    return { added: guests.length, error: null };
  },
);

// Moves a guest to a table's next free chair, or unseats them when tableId is null.
export const moveGuestAtom = atom(
  null,
  (get, set, guestId: string, tableId: string | null): EditResult => {
    if (!get(editModeAtom)) return "view-only";
    const guest = get(guestsAtom).find((g) => g.id === guestId);
    if (!guest) return "stale";

    let seat: Pick<Guest, "tableId" | "chairId" | "chairIndex"> = UNSEATED;
    if (tableId !== null) {
      const table = get(baseShapesAtom).find((s) => s.id === tableId);
      if (table?.type !== "table") return "stale";
      if (guest.tableId === tableId) return "ok";
      seat = nextFreeSeat(table, get(guestsByChairAtom));
      if (!seat) return "full";
    } else if (!guest.tableId) {
      return "ok";
    }

    set(guestsAtom, (prev) =>
      prev.map((g) => (g === guest ? { ...g, ...seat } : g)),
    );
    return "ok";
  },
);

// Renames a venue element. "Venue Space" is reserved in any casing and cannot be renamed.
export const renameElementAtom = atom(
  null,
  (get, set, elementId: string, title: string): EditResult => {
    if (!get(editModeAtom)) return "view-only";
    const element = get(baseShapesAtom).find((s) => s.id === elementId);
    if (element?.type !== "venue") return "stale";
    if (isVenueSpace(element) || isReservedTitle(title)) return "reserved";

    set(baseShapesAtom, (prev) =>
      prev.map((s) =>
        s === element
          ? { ...element, title: title.trim() || "Untitled Element" }
          : s,
      ),
    );
    return "ok";
  },
);
