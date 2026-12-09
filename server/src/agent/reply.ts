// The confirmation shown in the chat after an edit. It is written from the ops themselves,
// not by the model, so it always matches what changed (and is never in Devanagari).
import { allWords, type CaptionDoc, type Op, type StyleChange } from "@captionit/shared";

const COLOR_NAMES: Record<string, string> = {
  "#FFD400": "yellow",
  "#FF3B30": "red",
  "#34C759": "green",
  "#0A84FF": "blue",
  "#FFFFFF": "white",
  "#111111": "black",
  "#FF4FA3": "pink",
  "#FF9500": "orange",
  "#AF52DE": "purple",
};

export const NOT_UNDERSTOOD = 'Kuch samajh nahi aaya. Dobara bolo, jaise "free ko yellow karo"?';

/** e.g. `Done: "free" → yellow, bold; line 2 ("aaj ka din…") → happy` */
export function describeOps(doc: CaptionDoc, ops: Op[]): string {
  return "Done: " + listOps(doc, ops).join("; ");
}

/** One short description per op, e.g. `line 6 ("link bio mein…") → top`. */
export function listOps(doc: CaptionDoc, ops: Op[]): string[] {
  return ops.map((op) => describeOp(doc, op)).filter(Boolean);
}

function describeOp(doc: CaptionDoc, op: Op): string {
  switch (op.op) {
    case "setWordStyle":
      return `${wordNames(doc, op.wordIds)} → ${styleChange(op.style)}`;
    case "setLineEmotion":
      return `${lineNames(doc, op.lineIds)} → ${op.emotion}`;
    case "setPosition":
      return `captions → ${op.position}`;
    case "setLinePosition":
      return `${lineNames(doc, op.lineIds)} → ${op.position ?? "back with the others"}`;
    case "setAccent":
      return `highlight colour → ${colorName(op.color)}`;
    default:
      return "";
  }
}

function colorName(hex: string): string {
  return COLOR_NAMES[hex] ?? hex;
}

/** `"free"`, or `"aaj" (3×)` when the same word was changed in several places. */
function wordNames(doc: CaptionDoc, wordIds: string[]): string {
  const textById = new Map(allWords(doc).map((w) => [w.id, w.text]));
  const names = [...new Set(wordIds.map((id) => `"${textById.get(id)}"`))].join(", ");
  const count = wordIds.length > 1 ? ` (${wordIds.length}×)` : "";
  return names + count;
}

/** `line 2 ("aaj ka din…")`, or just `7 lines` when there are many. */
function lineNames(doc: CaptionDoc, lineIds: string[]): string {
  if (lineIds.length > 3) return `${lineIds.length} lines`;

  return lineIds
    .map((id) => {
      const index = doc.lines.findIndex((line) => line.id === id);
      const firstWords = doc.lines[index]?.words.slice(0, 3).map((w) => w.text).join(" ");
      return `line ${index + 1} ("${firstWords}…")`;
    })
    .join(", ");
}

/** `yellow, bold, bigger` */
function styleChange(style: StyleChange): string {
  const changes: string[] = [];

  if (style.color === null) changes.push("normal colour");
  else if (style.color) changes.push(colorName(style.color));

  if (style.bold === true) changes.push("bold");
  if (style.bold === false) changes.push("not bold");

  if (typeof style.scale === "number") {
    if (style.scale > 1) changes.push("bigger");
    else if (style.scale < 1) changes.push("smaller");
    else changes.push("normal size");
  }

  if (style.solo === true) changes.push("on its own, big");
  if (style.solo === false) changes.push("back in the line");
  if (style.stretch === true) changes.push("stretched");
  if (style.stretch === false) changes.push("not stretched");
  return changes.join(", ");
}
