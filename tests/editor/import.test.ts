import { beforeEach, describe, expect, test } from "bun:test";
import { createStore, Provider } from "jotai";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { Sidebar } from "../../src/components/Sidebar";
import {
  baseShapesAtom,
  editModeAtom,
  guestSearchAtom,
  guestSearchMatchesAtom,
  guestsAtom,
  historyAtom,
  importGuestsAtom,
  recordEditAtom,
  redoAtom,
  replaceVenueAtom,
  undoAtom,
  venueDataAtom,
} from "../../src/lib/atoms";
import {
  MAX_REQUEST_BYTES,
  parseGuestNames,
  planGuestImport,
} from "../../src/utils/guestImport";
import {
  UNSEATED,
  historyShortcut,
  isDeleteShortcut,
  seatAt,
} from "../../src/utils/venueUtils";
import type { Guest, Table, VenueData } from "../../shared/types/venue";

const table = (number: number): Table => ({
  type: "table",
  id: `t${number}`,
  number,
  x: 0,
  y: 0,
  radius: 60,
  capacity: 8,
});

const guest = (
  id: string,
  firstName: string,
  lastName: string,
  tableId?: string,
): Guest => ({
  id,
  firstName,
  lastName,
  ...(tableId ? seatAt(tableId, 0) : UNSEATED),
});

const venue = (): VenueData => ({
  shapes: [table(1), table(2), table(12)],
  guests: [
    guest("ann", "Ann", "Lee", "t1"),
    guest("bob", "Bob", "Stone", "t12"),
    guest("cat", "Cat", "Annis"),
  ],
  eventTitle: "Party",
  tableCounter: 13,
});

let store: ReturnType<typeof createStore>;

beforeEach(() => {
  store = createStore();
  store.set(editModeAtom, true);
  store.set(replaceVenueAtom, venue());
});

describe("parseGuestNames", () => {
  test.each<[string, string, string[]]>([
    [
      "LF, CRLF and commas",
      "Ann\nBob\r\nCat, Dan",
      ["Ann", "Bob", "Cat", "Dan"],
    ],
    ["blanks", " Ann ,, \r\n\r\n\t\n Bob ,", ["Ann", "Bob"]],
    ["duplicates", "Ann\nAnn", ["Ann", "Ann"]],
    ["quoted comma", '"Smith, John", Bob', ["Smith, John", "Bob"]],
    ["quoted line break", '"Ann\nLee"\nBob', ["Ann\nLee", "Bob"]],
    ["doubled quotes", '"Ann ""Annie"" Lee"', ['Ann "Annie" Lee']],
    ["quotes inside a name", 'Ann "Annie" Lee', ['Ann "Annie" Lee']],
    ["empty quotes", '"",Ann," "', ["Ann"]],
    ["header", "Name\nAnn", ["Ann"]],
    ["header after blank lines", "\n gUEST \r\nAnn", ["Ann"]],
    ["quoted header after a BOM", '\uFEFF"NAME"\nAnn', ["Ann"]],
    ["header word beside other names", "Name, Ann", ["Name", "Ann"]],
    ["header word later", "Ann\nGuest", ["Ann", "Guest"]],
    ["header only", "Name", []],
    ["nothing", "", []],
  ])("%s", (_label, text, names) => {
    expect(parseGuestNames(text)).toEqual({ names, error: null });
  });

  test.each([
    ['"Ann', 1],
    ['Ann\nBob\n"Cat, Dan\nEve', 3],
    ['Ann\n"Bob""', 2],
  ])("reports the line of the unclosed quote in %j", (text, line) => {
    const { names, error } = parseGuestNames(text);
    expect(names).toEqual([]);
    expect(error).toContain(`line ${line} `);
  });
});

describe("importGuestsAtom", () => {
  test("adds unseated guests with full names and unique IDs", () => {
    expect(store.set(importGuestsAtom, 'Name\n"Lee, Ann"\nBob\nBob')).toEqual({
      added: 3,
      error: null,
    });
    const added = store.get(guestsAtom).slice(3);
    expect(added.map(({ id, ...rest }) => rest)).toEqual(
      ["Lee, Ann", "Bob", "Bob"].map((firstName) => ({
        firstName,
        lastName: "",
        ...UNSEATED,
      })),
    );
    expect(new Set(added.map((g) => g.id)).size).toBe(3);
  });

  test.each([
    ["an unclosed quote", 'Ann\n"Bob', "line 2"],
    ["NUL", "Ann\nB\0b", "Name 2"],
    ["a lone high surrogate", "\uD800", "Name 1"],
    ["a lone low surrogate", "Ann,Bob,C\uDC00", "Name 3"],
    ["more than 1 MB", `Ann\n${"x".repeat(MAX_REQUEST_BYTES)}`, "too large"],
    ["too many bytes, not characters", "é".repeat(600_000), "too large"],
    ["no names", " \n,", "No names"],
  ])("rejects the whole batch for %s", (_label, text, message) => {
    const before = store.get(guestsAtom);
    let writes = 0;
    store.sub(venueDataAtom, () => writes++);
    const { added, error } = store.set(importGuestsAtom, text);
    expect(added).toBe(0);
    expect(error).toContain(message);
    expect(store.get(guestsAtom)).toBe(before);
    expect(writes).toBe(0);
  });

  test("accepts emoji, which are paired surrogates", () => {
    expect(store.set(importGuestsAtom, "Ann 🎉").error).toBeNull();
  });

  test("changes nothing in view-only mode", () => {
    store.set(editModeAtom, false);
    const before = store.get(guestsAtom);
    const { added, error } = store.set(importGuestsAtom, "Ann");
    expect(added).toBe(0);
    expect(error).toContain("view-only");
    expect(store.get(guestsAtom)).toBe(before);
  });

  test("is one undo step", () => {
    store.sub(venueDataAtom, () => store.set(recordEditAtom));
    const before = store.get(guestsAtom);
    store.set(importGuestsAtom, "Dan\nEve\nFay");
    const after = store.get(guestsAtom);
    expect(store.get(historyAtom).past).toHaveLength(1);

    expect(store.set(undoAtom)).toBe(true);
    expect(store.get(guestsAtom)).toEqual(before);
    expect(store.set(undoAtom)).toBe(false);

    expect(store.set(redoAtom)).toBe(true);
    expect(store.get(guestsAtom)).toEqual(after);
    expect(store.set(redoAtom)).toBe(false);
  });
});

describe("planGuestImport", () => {
  test("the size limit is exact and counts the whole request", () => {
    const withTitle = (length: number) => ({
      ...venue(),
      eventTitle: "x".repeat(length),
    });
    const guests = [...venue().guests, guest("new", "Ann", "")];
    const empty = JSON.stringify({
      venue_data: { ...withTitle(0), guests },
      pin: "x".repeat(22),
      expectedRevision: Number.MAX_SAFE_INTEGER,
    }).length;
    const room = MAX_REQUEST_BYTES - empty;
    const plan = (length: number) =>
      planGuestImport("Ann", withTitle(length), () => "new").error;
    expect(plan(room)).toBeNull();
    expect(plan(room + 1)).toContain("too large");
  });

  test("rejects guest IDs that are already taken", () => {
    expect(planGuestImport("Dan", venue(), () => "ann").error).not.toBeNull();
    expect(planGuestImport("Dan,Eve", venue(), () => "x").error).not.toBeNull();
  });
});

describe("guest search", () => {
  const search = (query: string) => {
    store.set(guestSearchAtom, query);
    const matches = store.get(guestSearchMatchesAtom);
    return matches && [...matches];
  };

  test("is off for blank text", () => {
    expect(search("")).toBeNull();
    expect(search("  ")).toBeNull();
  });

  test.each<[string, string[]]>([
    ["ANN", ["ann", "cat"]],
    ["ann lee", ["ann"]],
    [" stone ", ["bob"]],
    ["table 12", ["bob"]],
    ["Table 1", ["ann", "bob"]],
    ["table 2", []],
    ["unassigned", []],
    [".*", []],
  ])("%j", (query, ids) => {
    expect(search(query)).toEqual(ids);
  });

  const render = () =>
    // React separates adjacent text nodes with comments
    renderToString(
      createElement(
        Provider,
        { store },
        createElement(Sidebar, {
          guests: store.get(guestsAtom),
          tables: store
            .get(baseShapesAtom)
            .filter((s): s is Table => s.type === "table"),
        }),
      ),
    ).replaceAll("<!-- -->", "");

  test("hides rows but keeps every section and its count", () => {
    store.set(guestSearchAtom, "stone");
    const html = render();
    expect(html).toContain("Bob Stone");
    expect(html).not.toContain("Ann Lee");
    expect(html).not.toContain("Cat Annis");
    expect(html).toContain("Showing 1 of 3 guests");
    for (const text of ["Table 1<", "Table 2<", "Table 12<", "Unassigned"]) {
      expect(html).toContain(text);
    }
    expect(html.match(/1\/8/g)).toHaveLength(2);
    expect(html.match(/0\/8/g)).toHaveLength(1);
  });

  test("view-only mode has the search but not the import", () => {
    expect(render()).toContain("Bulk Import");
    store.set(editModeAtom, false);
    const html = render();
    expect(html).toContain("Search guests");
    expect(html).not.toContain("Bulk Import");
  });

  test.each(["INPUT", "TEXTAREA"])(
    "Delete and Ctrl+Z in %s stay off the canvas",
    (tagName) => {
      const target = { tagName } as unknown as EventTarget;
      const keys = { ctrlKey: true, metaKey: false, shiftKey: false };
      expect(isDeleteShortcut({ key: "Delete", target })).toBe(false);
      expect(
        historyShortcut({ key: "z", target, altKey: false, ...keys }),
      ).toBeNull();
    },
  );
});
