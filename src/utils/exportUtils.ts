import type Konva from "konva"; // Type only: tests run without a canvas
import type { Shape } from "../lib/atoms";
import type { Guest } from "../types/seatingChart";

/** An export failure whose message can be shown to the user. */
export class ExportError extends Error {}

const MAX_NAME_LENGTH = 60; // Stays under the 255-byte file name limit in any script

const toBaseName = (value: string): string =>
  Array.from(
    // Marks count only after a letter or digit, which leaves out emoji modifiers
    (
      value.normalize("NFC").match(/[\p{L}\p{N}][\p{L}\p{N}\p{M}]*/gu) ?? []
    ).join("-"),
  )
    .slice(0, MAX_NAME_LENGTH)
    .join("")
    .replace(/-+$/, "");

/** File name without extension: letters, digits and hyphens only. */
export const exportBaseName = (eventTitle: string, slug = ""): string =>
  toBaseName(eventTitle) || toBaseName(slug) || "chart";

/** Quotes a CSV field and stops spreadsheets from running it as a formula. */
export const csvField = (value: string | number): string => {
  const text = String(value);
  const safe = /^\s*[=+@\-\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
};

/** RFC 4180 guest list: by table number and seat, unassigned guests last. */
export const buildGuestListCsv = (shapes: Shape[], guests: Guest[]): string => {
  const tableNumbers = new Map<string, number>();
  for (const shape of shapes) {
    if (shape.type === "table") tableNumbers.set(shape.id, shape.number);
  }

  const rows = guests
    .map((guest) => {
      const table = tableNumbers.get(guest.tableId);
      const isSeated = table !== undefined && guest.chairIndex !== null;
      return {
        id: guest.id,
        name: `${guest.firstName} ${guest.lastName}`.trim() || "Unknown Guest",
        isSeated,
        table: isSeated ? table : 0,
        seat: isSeated ? guest.chairIndex + 1 : 0,
      };
    })
    .sort(
      (a, b) =>
        Number(b.isSeated) - Number(a.isSeated) ||
        a.table - b.table ||
        a.seat - b.seat ||
        a.name.localeCompare(b.name) ||
        a.id.localeCompare(b.id),
    );

  return [
    ["Table", "Seat", "Guest", "Status"],
    ...rows.map(({ isSeated, table, seat, name }) =>
      isSeated ? [table, seat, name, "Assigned"] : ["", "", name, "Unassigned"],
    ),
  ]
    .map((row) => row.map(csvField).join(",") + "\r\n")
    .join("");
};

const PADDING = 20;
const PIXEL_RATIO = 2;
// Browsers return a blank or no image above their canvas limits
const MAX_SIDE_PX = 16384;
const MAX_AREA_PX = 2 ** 26;

/**
 * Draws the whole chart, without editing controls, on an opaque background.
 * Synchronous, so the changes to the live stage are undone before it repaints.
 */
export const renderStageToCanvas = (
  stage: Konva.Stage,
  background: string,
): HTMLCanvasElement => {
  const position = stage.position();
  const scale = stage.scale();
  const hidden: Konva.Node[] = [];
  let canvas: HTMLCanvasElement;

  try {
    stage.position({ x: 0, y: 0 });
    stage.scale({ x: 1, y: 1 });
    for (const node of stage.find("Transformer, Label, .controls")) {
      if (!node.visible()) continue;
      hidden.push(node);
      node.visible(false);
    }

    const rect = stage.getClientRect({ skipTransform: false });
    if (!(rect.width > 0 && rect.height > 0)) {
      throw new ExportError(
        "The chart is empty. Add a table or element before you export it.",
      );
    }
    const x = Math.floor(rect.x - PADDING);
    const y = Math.floor(rect.y - PADDING);
    const width = Math.ceil(rect.x + rect.width + PADDING) - x;
    const height = Math.ceil(rect.y + rect.height + PADDING) - y;
    const widthPx = width * PIXEL_RATIO;
    const heightPx = height * PIXEL_RATIO;
    // Negated, so NaN is refused too
    if (
      !(
        Math.max(widthPx, heightPx) <= MAX_SIDE_PX &&
        widthPx * heightPx <= MAX_AREA_PX
      )
    ) {
      throw new ExportError(
        "The chart is too large for one image. Move its items closer together and try again.",
      );
    }
    canvas = stage.toCanvas({ x, y, width, height, pixelRatio: PIXEL_RATIO });
  } finally {
    hidden.forEach((node) => node.visible(true));
    stage.scale(scale);
    stage.position(position);
  }

  const context = canvas.getContext("2d");
  context.setTransform(1, 0, 0, 1, 0, 0); // Konva leaves its scale and offset set
  context.globalCompositeOperation = "destination-over";
  context.fillStyle = background;
  context.fillRect(0, 0, canvas.width, canvas.height);
  return canvas;
};

const downloadBlob = (blob: Blob, fileName: string) => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  try {
    link.click();
  } finally {
    link.remove();
    // Some browsers read the URL only after the click returns
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
};

/** Downloads the chart as a PNG. Throws an ExportError if it cannot be drawn. */
export const exportStageToPng = async (
  stage: Konva.Stage | null,
  { baseName }: { baseName: string },
): Promise<void> => {
  if (!stage) {
    throw new ExportError("The chart is still loading. Try again in a moment.");
  }
  // The body has the bg-background color of the current theme
  const { backgroundColor } = getComputedStyle(document.body);
  const canvas = renderStageToCanvas(stage, backgroundColor);
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/png"),
  );
  if (!blob) {
    throw new ExportError(
      "This browser could not create the image. The chart may be too large for it.",
    );
  }
  downloadBlob(blob, `${baseName}.png`);
};

/** Downloads the guest list as a CSV. Throws an ExportError if it is empty. */
export const exportGuestListToCsv = (
  shapes: Shape[],
  guests: Guest[],
  { baseName }: { baseName: string },
): void => {
  if (guests.length === 0) {
    throw new ExportError(
      "The guest list is empty. Add a guest before you export it.",
    );
  }
  // Excel needs the byte order mark to read accented names as UTF-8
  const csv = `\uFEFF${buildGuestListCsv(shapes, guests)}`;
  downloadBlob(
    new Blob([csv], { type: "text/csv;charset=utf-8" }),
    `${baseName}.csv`,
  );
};
