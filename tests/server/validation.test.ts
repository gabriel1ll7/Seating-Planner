import { describe, expect, test } from "bun:test";
import {
  chairIdFor,
  normalizeVenueData,
  recoverLegacyVenueData,
} from "../../shared/types/venue";

const table = (overrides = {}) => ({
  type: "table",
  id: "t1",
  number: 1,
  x: 0,
  y: -5.5,
  radius: 60,
  capacity: 8,
  ...overrides,
});
const element = (overrides = {}) => ({
  type: "venue",
  id: "v1",
  title: "Stage",
  x: 1,
  y: 2,
  width: 200,
  height: 150,
  ...overrides,
});
const guest = (overrides = {}) => ({
  id: "g1",
  firstName: "Ada",
  lastName: "",
  tableId: null,
  chairId: null,
  chairIndex: null,
  ...overrides,
});
const venue = (overrides = {}) => ({
  shapes: [table(), element()],
  guests: [guest()],
  eventTitle: "My Event",
  tableCounter: 2,
  ...overrides,
});
const seated = { tableId: "t1", chairId: "t1---3", chairIndex: 3 };

describe("normalizeVenueData", () => {
  test("keeps valid data and drops unknown fields", () => {
    const data = venue({ guests: [guest(seated)] });
    expect(normalizeVenueData({ ...data, extra: 1 })).toEqual(data as never);
    expect(chairIdFor("t1", 3)).toBe("t1---3");
  });

  test("keeps optional shape fields, including falsy values", () => {
    const style = { color: "", stroke: "#000", strokeWidth: 0 };
    const data = venue({
      shapes: [
        table({ draggable: false }),
        element({ ...style, draggable: true }),
      ],
    });
    expect(normalizeVenueData(data)).toStrictEqual(data as never);
  });

  test.each([
    ["chairIndex only", { tableId: "t1", chairId: undefined, chairIndex: 3 }],
    ["chairId only", { tableId: "", chairId: "t1---3", chairIndex: null }],
  ])("completes a legacy seat with %s", (_name, seat) => {
    const result = normalizeVenueData(venue({ guests: [guest(seat)] }));
    expect(result?.guests[0]).toEqual(guest(seated));
  });

  test("turns empty sentinels into null", () => {
    const legacy = guest({ tableId: "", chairId: "", chairIndex: undefined });
    const result = normalizeVenueData(venue({ guests: [legacy] }));
    expect(result?.guests[0]).toEqual(guest());
  });

  test("accepts generated table IDs that contain the separator", () => {
    const id = "table-1700000000000---ab";
    const data = venue({
      shapes: [table({ id })],
      guests: [guest({ chairId: `${id}---0` })],
    });
    expect(normalizeVenueData(data)?.guests[0].tableId).toBe(id);
  });

  test.each<[string, unknown]>([
    ["null", null],
    ["empty object", {}],
    ["array", []],
    ["missing guests", venue({ guests: undefined })],
    ["non-string title", venue({ eventTitle: 1 })],
    ["NUL in text", venue({ eventTitle: "a\0" })],
    ["lone surrogate in text", venue({ eventTitle: "\ud800" })],
    ["zero counter", venue({ tableCounter: 0 })],
    ["fractional counter", venue({ tableCounter: 1.5 })],
    ["unknown shape type", venue({ shapes: [table({ type: "x" })] })],
    ["NaN position", venue({ shapes: [table({ x: NaN })] })],
    ["infinite position", venue({ shapes: [element({ y: Infinity })] })],
    ["zero radius", venue({ shapes: [table({ radius: 0 })] })],
    ["negative width", venue({ shapes: [element({ width: -1 })] })],
    ["capacity 5", venue({ shapes: [table({ capacity: 5 })] })],
    ["capacity 13", venue({ shapes: [table({ capacity: 13 })] })],
    ["fractional capacity", venue({ shapes: [table({ capacity: 7.5 })] })],
    [
      "non-boolean table draggable",
      venue({ shapes: [table({ draggable: "true" })] }),
    ],
    [
      "null element draggable",
      venue({ shapes: [element({ draggable: null })] }),
    ],
    ["non-text color", venue({ shapes: [element({ color: 1 })] })],
    ["non-text stroke", venue({ shapes: [element({ stroke: null })] })],
    ["text stroke width", venue({ shapes: [element({ strokeWidth: "1" })] })],
    [
      "negative stroke width",
      venue({ shapes: [element({ strokeWidth: -1 })] }),
    ],
    ["duplicate shape ID", venue({ shapes: [table(), element({ id: "t1" })] })],
    [
      "shape ID equal to a chair ID",
      venue({ shapes: [table(), element({ id: "t1---0" })] }),
    ],
    ["empty guest ID", venue({ guests: [guest({ id: " " })] })],
    ["duplicate guest ID", venue({ guests: [guest(), guest()] })],
    [
      "unknown table",
      venue({ guests: [guest({ tableId: "gone", chairIndex: 0 })] }),
    ],
    [
      "non-table reference",
      venue({ guests: [guest({ tableId: "v1", chairIndex: 0 })] }),
    ],
    [
      "seat beyond capacity",
      venue({ guests: [guest({ tableId: "t1", chairIndex: 8 })] }),
    ],
    [
      "negative seat",
      venue({ guests: [guest({ tableId: "t1", chairIndex: -1 })] }),
    ],
    ["table without seat", venue({ guests: [guest({ tableId: "t1" })] })],
    ["seat without table", venue({ guests: [guest({ chairIndex: 1 })] })],
    [
      "conflicting seat fields",
      venue({ guests: [guest({ ...seated, chairIndex: 4 })] }),
    ],
    [
      "non-canonical chair ID",
      venue({ guests: [guest({ chairId: "t1---03" })] }),
    ],
    [
      "double occupation",
      venue({ guests: [guest(seated), guest({ ...seated, id: "g2" })] }),
    ],
  ])("rejects %s", (_name, input) => {
    expect(normalizeVenueData(input)).toBeNull();
  });
});

test("recoverLegacyVenueData unassigns only guests without a valid seat", () => {
  const data = venue({
    guests: [
      guest(seated),
      guest({ ...seated, id: "g2" }),
      guest({ id: "g3", tableId: "gone", chairIndex: 0 }),
    ],
  });
  expect(normalizeVenueData(data)).toBeNull();
  expect(recoverLegacyVenueData(data)?.guests).toEqual([
    guest(seated),
    guest({ id: "g2" }),
    guest({ id: "g3" }),
  ]);
  expect(recoverLegacyVenueData({})).toBeNull();
});
