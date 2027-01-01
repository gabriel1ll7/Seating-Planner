import { describe, expect, mock, spyOn, test } from "bun:test";
import type Konva from "konva";
import type { Shape } from "../../src/lib/atoms";
import type { Guest, Table } from "../../src/types/seatingChart";
import {
  ExportError,
  buildGuestListCsv,
  csvField,
  exportBaseName,
  exportGuestListToCsv,
  exportStageToPng,
  renderStageToCanvas,
} from "../../src/utils/exportUtils";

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
  lastName = "",
  tableId: string | null = null,
  chairIndex: number | null = null,
): Guest => ({
  id,
  firstName,
  lastName,
  tableId,
  chairIndex,
  chairId: tableId && `${tableId}-chair-${chairIndex}`,
});

const HEADER = '"Table","Seat","Guest","Status"\r\n';

describe("export file name", () => {
  test("keeps only letters, digits and hyphens", () => {
    expect(exportBaseName("Ann & Bob's: 2025/06 ")).toBe("Ann-Bob-s-2025-06");
    expect(exportBaseName("../../etc/passwd")).toBe("etc-passwd");
    expect(exportBaseName("Zoë ❤️ Jürgen")).toBe("Zoë-Jürgen");
  });

  test("falls back to the slug, then to chart", () => {
    expect(exportBaseName(" ... ", "ab_c")).toBe("ab-c");
    expect(exportBaseName("", "")).toBe("chart");
  });

  test("limits the length without a trailing hyphen", () => {
    expect(exportBaseName("a".repeat(59) + " bcd")).toBe("a".repeat(59));
  });
});

describe("guest list CSV", () => {
  test("sorts by table number and seat, unassigned guests last", () => {
    const shapes: Shape[] = [table(10), table(2)];
    const guests = [
      guest("a", "Una"),
      guest("b", "Ten", "", "t10", 0),
      guest("c", "Two", "B", "t2", 7),
      guest("d", "Two", "A", "t2", 0),
      guest("e", "Lost", "", "gone", 3),
    ];
    expect(buildGuestListCsv(shapes, guests)).toBe(
      HEADER +
        '"2","1","Two A","Assigned"\r\n' +
        '"2","8","Two B","Assigned"\r\n' +
        '"10","1","Ten","Assigned"\r\n' +
        '"","","Lost","Unassigned"\r\n' +
        '"","","Una","Unassigned"\r\n',
    );
    expect(guests[0].id).toBe("a"); // The input keeps its order
  });

  test("breaks ties by name, then by id", () => {
    const shapes: Shape[] = [table(1), { ...table(1), id: "copy" }];
    const sameSeat = [
      guest("a", "Zed", "", "t1", 0),
      guest("b", "Amy", "", "copy", 0),
    ];
    expect(buildGuestListCsv(shapes, sameSeat)).toBe(
      HEADER + '"1","1","Amy","Assigned"\r\n"1","1","Zed","Assigned"\r\n',
    );

    // Both spellings of ë compare as equal, so only the id orders them
    const composed = guest("a", "Zo\u00eb");
    const decomposed = guest("b", "Zoe\u0308");
    const sorted =
      HEADER +
      '"","","Zo\u00eb","Unassigned"\r\n"","","Zoe\u0308","Unassigned"\r\n';
    expect(buildGuestListCsv([], [composed, decomposed])).toBe(sorted);
    expect(buildGuestListCsv([], [decomposed, composed])).toBe(sorted);
  });

  test("quotes commas, quotes and line breaks", () => {
    expect(
      buildGuestListCsv([], [guest("a", 'Al "Ace"', "Ray, Jr.\nEsq.")]),
    ).toBe(HEADER + '"","","Al ""Ace"" Ray, Jr.\nEsq.","Unassigned"\r\n');
  });

  test("disarms formulas, also after whitespace", () => {
    for (const text of [
      "=1+1",
      "+1",
      "-1",
      "@SUM(A1)",
      "\tx",
      "\rx",
      "  =1+1",
      "\n@x",
      "\u00a0-1",
    ]) {
      expect(csvField(text)).toBe(`"'${text}"`);
    }
    expect(csvField("Ann-Marie = +1")).toBe('"Ann-Marie = +1"');
    expect(buildGuestListCsv([], [guest("a", "  ", '=HYPERLINK("x")')])).toBe(
      HEADER + `"","","'=HYPERLINK(""x"")","Unassigned"\r\n`,
    );
  });

  test("refuses an empty guest list", () => {
    expect(() =>
      exportGuestListToCsv([table(1)], [], { baseName: "x" }),
    ).toThrow(ExportError);
  });

  test("downloads UTF-8 with a byte order mark and intact names", async () => {
    const blobs: Blob[] = [];
    const link = { href: "", download: "", click: mock(), remove: mock() };
    const originalDocument = Object.getOwnPropertyDescriptor(
      globalThis,
      "document",
    );
    try {
      spyOn(URL, "createObjectURL").mockImplementation((blob) => {
        blobs.push(blob as Blob);
        return "blob:guests";
      });
      // The delayed URL cleanup must not outlive the test
      spyOn(globalThis, "setTimeout").mockImplementation(
        (() => 0) as unknown as typeof setTimeout,
      );
      Object.defineProperty(globalThis, "document", {
        configurable: true,
        value: { createElement: () => link, body: { append: () => {} } },
      });
      exportGuestListToCsv(
        [table(1)],
        [
          guest("a", "Ștefan", "Țepeș", "t1", 0),
          guest("b", "Renée", "", "t1", 1),
        ],
        { baseName: "wedding" },
      );
    } finally {
      mock.restore();
      if (originalDocument) {
        Object.defineProperty(globalThis, "document", originalDocument);
      } else {
        Reflect.deleteProperty(globalThis, "document");
      }
    }

    expect(link.click).toHaveBeenCalledTimes(1);
    expect(link.href).toBe("blob:guests");
    expect(link.download).toBe("wedding.csv");
    expect(blobs).toHaveLength(1);
    // Blob.text() may drop the mark, so check the bytes
    const bytes = new Uint8Array(await blobs[0].arrayBuffer());
    expect(Array.from(bytes.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
    expect(new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes)).toBe(
      "\uFEFF" +
        HEADER +
        '"1","1","Ștefan Țepeș","Assigned"\r\n' +
        '"1","2","Renée","Assigned"\r\n',
    );
  });
});

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

const fakeStage = (rect: Rect) => {
  const state = {
    position: { x: 30, y: -40 },
    scale: { x: 0.5, y: 0.5 },
    visible: [true, false],
  };
  const calls: unknown[] = [];
  const snapshot = () => structuredClone(state);
  const context = {
    setTransform: (...args: number[]) => calls.push(["setTransform", ...args]),
    fillRect: (...args: number[]) =>
      calls.push([
        "fillRect",
        ...args,
        context.fillStyle,
        context.globalCompositeOperation,
      ]),
    fillStyle: "",
    globalCompositeOperation: "source-over",
  };
  const stage = {
    position: (value?: typeof state.position) =>
      value ? (state.position = value) : state.position,
    scale: (value?: typeof state.scale) =>
      value ? (state.scale = value) : state.scale,
    find: (selector: string) => {
      calls.push(["find", selector]);
      return state.visible.map((_, i) => ({
        visible: (value?: boolean) =>
          value === undefined ? state.visible[i] : (state.visible[i] = value),
      }));
    },
    getClientRect: () => {
      calls.push(["getClientRect", snapshot()]);
      return rect;
    },
    toCanvas: (config: Rect & { pixelRatio: number }) => {
      calls.push(["toCanvas", config, snapshot()]);
      return {
        width: config.width * config.pixelRatio,
        height: config.height * config.pixelRatio,
        getContext: () => context,
      };
    },
  };
  return { stage: stage as unknown as Konva.Stage, calls, snapshot };
};

describe("chart image", () => {
  const clean = {
    position: { x: 0, y: 0 },
    scale: { x: 1, y: 1 },
    visible: [false, false],
  };

  test("draws all content unscaled, without controls, then restores the stage", () => {
    const { stage, calls, snapshot } = fakeStage({
      x: -10.5,
      y: 5,
      width: 100,
      height: 50,
    });
    const before = snapshot();
    renderStageToCanvas(stage, "rgb(1, 2, 3)");
    expect(calls).toEqual([
      ["find", "Transformer, Label, .controls"],
      ["getClientRect", clean],
      [
        "toCanvas",
        { x: -31, y: -15, width: 141, height: 90, pixelRatio: 2 },
        clean,
      ],
      ["setTransform", 1, 0, 0, 1, 0, 0],
      ["fillRect", 0, 0, 282, 180, "rgb(1, 2, 3)", "destination-over"],
    ]);
    expect(snapshot()).toEqual(before);
  });

  test.each([
    ["empty", { x: 0, y: 0, width: 0, height: 0 }, "empty"],
    ["too wide", { x: 0, y: 0, width: 9000, height: 10 }, "too large"],
    ["too big in area", { x: 0, y: 0, width: 5000, height: 5000 }, "too large"],
    ["infinite", { x: 0, y: 0, width: Infinity, height: 10 }, "too large"],
    ["not a number", { x: NaN, y: 0, width: 10, height: 10 }, "too large"],
  ])("refuses a chart that is %s and restores the stage", (_, rect, reason) => {
    const { stage, calls, snapshot } = fakeStage(rect);
    const before = snapshot();
    expect(() => renderStageToCanvas(stage, "white")).toThrow(reason);
    expect(calls.some((call) => call[0] === "toCanvas")).toBe(false);
    expect(snapshot()).toEqual(before);
  });

  test("restores the stage if drawing fails", () => {
    const { stage, snapshot } = fakeStage({ x: 0, y: 0, width: 9, height: 9 });
    const before = snapshot();
    stage.toCanvas = () => {
      throw new Error("out of memory");
    };
    expect(() => renderStageToCanvas(stage, "white")).toThrow("out of memory");
    expect(snapshot()).toEqual(before);
  });

  test("refuses to export before the stage is mounted", async () => {
    await expect(exportStageToPng(null, { baseName: "x" })).rejects.toThrow(
      ExportError,
    );
  });
});
