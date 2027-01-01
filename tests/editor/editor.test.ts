import { beforeEach, describe, expect, test } from "bun:test";
import { createStore } from "jotai";
import {
  addGuestAtom,
  addTableAtom,
  baseShapesAtom,
  changeTableCapacityAtom,
  deleteSelectedShapeAtom,
  editModeAtom,
  guestsAtom,
  guestsByChairAtom,
  moveGuestAtom,
  renameElementAtom,
  saveChairGuestAtom,
  selectedShapeIdAtom,
  tableCounterAtom,
  venueDataAtom,
  venueSpaceLockedAtom,
} from "../../src/lib/atoms";
import {
  UNSEATED,
  historyShortcut,
  isDeleteShortcut,
  seatAt,
  squareBox,
} from "../../src/utils/venueUtils";
import {
  chairIdFor,
  normalizeVenueData,
  type Guest,
  type Table,
  type VenueElement,
} from "../../shared/types/venue";

const table = (id: string, capacity = 6): Table => ({
  type: "table",
  id,
  number: 1,
  x: 0,
  y: 0,
  radius: 60,
  capacity,
});

const element = (id: string, title: string): VenueElement => ({
  type: "venue",
  id,
  title,
  x: 0,
  y: 0,
  width: 100,
  height: 100,
});

const guest = (id: string, tableId?: string, chairIndex = 0): Guest => ({
  id,
  firstName: id,
  lastName: "",
  ...(tableId ? seatAt(tableId, chairIndex) : UNSEATED),
});

// nanoid suffixes may contain dashes, so a table ID can include the chair separator
const DASHED = "table-1---a";

let store: ReturnType<typeof createStore>;
const guestById = (id: string) =>
  store.get(guestsAtom).find((g) => g.id === id);

beforeEach(() => {
  store = createStore();
  store.set(editModeAtom, true);
  store.set(baseShapesAtom, [
    element("space", "Venue Space"),
    element("bar", "Bar"),
    table("t1", 7),
    table(DASHED),
  ]);
  store.set(guestsAtom, [
    guest("ann", "t1", 0),
    guest("bob", "t1", 6),
    guest("cat", DASHED, 0),
    guest("dan"),
  ]);
});

describe("delete shortcut", () => {
  const press = (key: string, target: unknown = { tagName: "BODY" }) =>
    isDeleteShortcut({ key, target: target as EventTarget });

  test("accepts Delete and Backspace on the page only", () => {
    expect(press("Delete")).toBe(true);
    expect(press("Backspace")).toBe(true);
    expect(press("Delete", null)).toBe(true);
    expect(press("a")).toBe(false);
  });

  test.each(["INPUT", "TEXTAREA", "SELECT"])(
    "ignores focus in %s",
    (tagName) => {
      expect(press("Delete", { tagName })).toBe(false);
      expect(press("Backspace", { tagName })).toBe(false);
    },
  );

  test("ignores contenteditable and dialogs", () => {
    expect(
      press("Backspace", { tagName: "DIV", isContentEditable: true }),
    ).toBe(false);
    const inDialog = { tagName: "BUTTON", closest: () => ({}) };
    expect(press("Delete", inDialog)).toBe(false);
  });
});

describe("undo and redo shortcuts", () => {
  const press = (
    key: string,
    modifiers: Partial<KeyboardEvent> = { ctrlKey: true },
    target: unknown = { tagName: "BODY" },
  ) =>
    historyShortcut({
      key,
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
      altKey: false,
      ...modifiers,
      target: target as EventTarget,
    });

  test("maps the Windows and Mac keys", () => {
    expect(press("z")).toBe("undo");
    expect(press("z", { metaKey: true })).toBe("undo");
    expect(press("Z", { ctrlKey: true, shiftKey: true })).toBe("redo");
    expect(press("Z", { metaKey: true, shiftKey: true })).toBe("redo");
    expect(press("y")).toBe("redo");
  });

  test("ignores other keys, form fields and dialogs", () => {
    expect(press("z", {})).toBeNull();
    expect(press("z", { ctrlKey: true, altKey: true })).toBeNull();
    expect(press("y", { metaKey: true })).toBeNull();
    expect(press("a")).toBeNull();
    expect(press("z", { ctrlKey: true }, { tagName: "INPUT" })).toBeNull();
    const inDialog = { tagName: "BUTTON", closest: () => ({}) };
    expect(press("z", { ctrlKey: true }, inDialog)).toBeNull();
  });
});

describe("adding a table", () => {
  test("adds the table and raises the counter in one update", () => {
    let updates = 0;
    store.sub(venueDataAtom, () => updates++);
    expect(store.set(addTableAtom)).toMatchObject({ number: 1, capacity: 8 });
    expect(updates).toBe(1);
    expect(store.get(tableCounterAtom)).toBe(2);
    expect(store.set(addTableAtom)).toMatchObject({ number: 2 });
    expect(store.get(baseShapesAtom)).toHaveLength(6);
  });

  test("does nothing in view mode", () => {
    store.set(editModeAtom, false);
    expect(store.set(addTableAtom)).toBeNull();
    expect(store.get(baseShapesAtom)).toHaveLength(4);
    expect(store.get(tableCounterAtom)).toBe(1);
  });
});

describe("deleting the selected shape", () => {
  test("unseats the table's guests in the same update and clears the selection", () => {
    const snapshots: ReturnType<typeof normalizeVenueData>[] = [];
    store.sub(venueDataAtom, () =>
      snapshots.push(normalizeVenueData(store.get(venueDataAtom))),
    );
    store.set(selectedShapeIdAtom, "t1");

    expect(store.set(deleteSelectedShapeAtom)).toBe(true);
    expect(store.get(baseShapesAtom).some((s) => s.id === "t1")).toBe(false);
    expect(guestById("ann")).toEqual(guest("ann"));
    expect(guestById("bob")).toEqual(guest("bob"));
    expect(guestById("cat")).toEqual(guest("cat", DASHED, 0));
    expect(store.get(selectedShapeIdAtom)).toBeNull();
    // Subscribers never see guests seated at a missing table
    expect(snapshots).toHaveLength(1);
    expect(snapshots[0]).not.toBeNull();
  });

  test("does nothing in view mode or without a selection", () => {
    expect(store.set(deleteSelectedShapeAtom)).toBe(false);
    store.set(selectedShapeIdAtom, "t1");
    store.set(editModeAtom, false);
    expect(store.set(deleteSelectedShapeAtom)).toBe(false);
    expect(store.get(baseShapesAtom)).toHaveLength(4);
    expect(store.get(selectedShapeIdAtom)).toBe("t1");
  });

  test("keeps the venue space while it is locked", () => {
    store.set(selectedShapeIdAtom, "space");
    store.set(venueSpaceLockedAtom, true);
    expect(store.set(deleteSelectedShapeAtom)).toBe(false);
    store.set(venueSpaceLockedAtom, false);
    expect(store.set(deleteSelectedShapeAtom)).toBe(true);
  });
});

describe("changing table capacity", () => {
  test("shrinking unseats only the guest whose chair was removed", () => {
    const displaced = store.set(changeTableCapacityAtom, "t1", -1);
    expect(displaced.map((g) => g.id)).toEqual(["bob"]);
    expect(guestById("bob")).toEqual(guest("bob"));
    expect(guestById("ann")).toEqual(guest("ann", "t1", 0));
    expect(normalizeVenueData(store.get(venueDataAtom))).not.toBeNull();
  });

  test("respects limits and view mode", () => {
    const before = store.get(baseShapesAtom);
    store.set(changeTableCapacityAtom, DASHED, -1);
    store.set(editModeAtom, false);
    store.set(changeTableCapacityAtom, "t1", -1);
    expect(store.get(baseShapesAtom)).toBe(before);
    expect(guestById("bob")).toEqual(guest("bob", "t1", 6));
  });
});

describe("assigning a guest to a chair", () => {
  const save = (chairId: string, guestId: string | null = null) =>
    store.set(saveChairGuestAtom, {
      chairId,
      guestId,
      firstName: "New",
      lastName: "Name",
    });

  test("seats a new guest, including at table IDs containing the separator", () => {
    const chairId = chairIdFor(DASHED, 1);
    expect(save(chairId)).toBe("ok");
    expect(store.get(guestsByChairAtom).get(chairId)).toMatchObject({
      firstName: "New",
      tableId: DASHED,
      chairId,
      chairIndex: 1,
    });
  });

  test("renames the guest already in the chair", () => {
    expect(save(chairIdFor("t1", 0), "ann")).toBe("ok");
    expect(guestById("ann")).toMatchObject({
      firstName: "New",
      ...seatAt("t1", 0),
    });
    expect(store.get(guestsAtom)).toHaveLength(4);
  });

  test("rejects occupied, stale and view-only saves without changing guests", () => {
    const before = store.get(guestsAtom);
    expect(save(chairIdFor("t1", 0))).toBe("occupied");
    expect(save(chairIdFor("t1", 0), "bob")).toBe("occupied");
    expect(save(chairIdFor("t1", 1), "gone")).toBe("stale");
    expect(save(chairIdFor("t1", 7))).toBe("stale");
    expect(save(chairIdFor("gone", 0))).toBe("stale");
    store.set(editModeAtom, false);
    expect(save(chairIdFor("t1", 1))).toBe("view-only");
    expect(store.get(guestsAtom)).toBe(before);
  });
});

describe("dropping a guest on a table", () => {
  test("moves to the next free chair and frees the old one", () => {
    expect(store.set(moveGuestAtom, "ann", DASHED)).toBe("ok");
    expect(guestById("ann")).toEqual(guest("ann", DASHED, 1));
    expect(store.get(guestsByChairAtom).has(chairIdFor("t1", 0))).toBe(false);
  });

  test("unseats with all three seat fields null", () => {
    expect(store.set(moveGuestAtom, "ann", null)).toBe("ok");
    expect(guestById("ann")).toEqual(guest("ann"));
  });

  test("rejects full tables, stale drops and view mode without changing guests", () => {
    for (let i = 1; i < 6; i++) {
      expect(store.set(addGuestAtom, `g${i}`, DASHED)).toBe("ok");
    }
    const before = store.get(guestsAtom);
    expect(store.set(moveGuestAtom, "dan", DASHED)).toBe("full");
    expect(store.set(addGuestAtom, "extra", DASHED)).toBe("full");
    expect(store.set(moveGuestAtom, "gone", "t1")).toBe("stale");
    expect(store.set(moveGuestAtom, "dan", "gone")).toBe("stale");
    expect(store.set(moveGuestAtom, "dan", "bar")).toBe("stale");
    store.set(editModeAtom, false);
    expect(store.set(moveGuestAtom, "dan", "t1")).toBe("view-only");
    expect(store.get(guestsAtom)).toBe(before);
  });
});

describe("renaming an element", () => {
  test.each(["Venue Space", "venue space", "  VENUE SPACE "])(
    "rejects the reserved name %p",
    (title) => {
      expect(store.set(renameElementAtom, "bar", title)).toBe("reserved");
      expect(store.get(baseShapesAtom)[1]).toEqual(element("bar", "Bar"));
    },
  );

  test("trims other names and protects the venue space itself", () => {
    expect(store.set(renameElementAtom, "bar", " Stage ")).toBe("ok");
    expect(store.get(baseShapesAtom)[1]).toEqual(element("bar", "Stage"));
    expect(store.set(renameElementAtom, "space", "Hall")).toBe("reserved");
  });
});

describe("table transform box", () => {
  const oldBox = { x: 10, y: 20, width: 100, height: 100, rotation: 0 };

  test("keeps the new origin when dragging the top-left corner", () => {
    const newBox = { x: -20, y: -10, width: 130, height: 130, rotation: 0 };
    expect(squareBox(oldBox, newBox)).toEqual(newBox);
  });

  test("rejects boxes that are too small", () => {
    expect(squareBox(oldBox, { ...oldBox, width: 5, height: 5 })).toBe(oldBox);
  });
});
