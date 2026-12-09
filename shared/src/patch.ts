// Every change to a CaptionDoc is a list of ops. The server applies them to the latest
// version in one transaction, so the worker and the editor never overwrite each other.
//
// Rule: an op with by:"ai" never replaces a value the user set (by:"user").
// That is what lets the AI's emphasis/emotion pass arrive after the user has already edited.

import { changeLook, type LookChange } from "./look";
import type { By, CaptionDoc, Emotion, Line, Position, StageStatus, Word, WordProsody } from "./types";

// ---------- Ops ----------

/** Style fields to change on a word. null removes the field (back to the default look). */
export interface StyleChange {
  emphasis?: boolean | null;
  color?: string | null;
  bold?: boolean | null;
  scale?: number | null;
  solo?: boolean | null;
  stretch?: boolean | null;
}

export type Op =
  /** The first transcript. Only applies while the doc has no lines. */
  | { op: "setLines"; lines: Line[] }
  | {
      op: "setProsody";
      words: { id: string; prosody: WordProsody }[];
      lines: { id: string; loudZ: number; pitchZ: number }[];
    }
  | { op: "setWordStyle"; wordIds: string[]; style: StyleChange; by: By }
  | { op: "setWordText"; wordId: string; text: string; by: By }
  | { op: "setLineEmotion"; lineIds: string[]; emotion: Emotion; by: By }
  | { op: "setPosition"; position: Position; by: By }
  /** Moves only these lines. null = back to the global position. */
  | { op: "setLinePosition"; lineIds: string[]; position: Position | null; by: By }
  | { op: "setAccent"; color: string; by: By }
  /** Fonts, sizes, upcoming words, shake and stretch; only the fields given change. Only the editor sends it. */
  | { op: "setLook"; look: LookChange }
  | { op: "setStage"; stage: keyof CaptionDoc["stages"]; status: StageStatus };

type OpOf<Name extends Op["op"]> = Extract<Op, { op: Name }>;

export interface ApplyResult {
  doc: CaptionDoc;
  /** Human-readable notes for ops (or parts of ops) that were not applied. */
  skipped: string[];
  changed: boolean;
}

// ---------- Applying ----------

/** The doc being changed, with lookups by ID and a record of what happened. */
class Patch {
  words: Map<string, Word>;
  lines: Map<string, Line>;
  skipped: string[] = [];
  changed = false;

  constructor(public doc: CaptionDoc) {
    this.words = new Map(allWords(doc).map((w) => [w.id, w]));
    this.lines = new Map(doc.lines.map((line) => [line.id, line]));
  }

  skip(note: string) {
    this.skipped.push(note);
  }
}

/** Returns a new doc; the input is not modified. */
export function applyPatch(input: CaptionDoc, ops: Op[]): ApplyResult {
  const patch = new Patch(structuredClone(input));

  for (const op of ops) {
    applyOp(patch, op);
  }

  if (patch.changed) patch.doc.version = input.version + 1;
  return { doc: patch.doc, skipped: patch.skipped, changed: patch.changed };
}

function applyOp(patch: Patch, op: Op) {
  switch (op.op) {
    case "setLines":
      return setLines(patch, op);
    case "setProsody":
      return setProsody(patch, op);
    case "setWordStyle":
      return setWordStyle(patch, op);
    case "setWordText":
      return setWordText(patch, op);
    case "setLineEmotion":
      return setLineEmotion(patch, op);
    case "setPosition":
      return setPosition(patch, op);
    case "setLinePosition":
      return setLinePosition(patch, op);
    case "setAccent":
      return setAccent(patch, op);
    case "setLook":
      return setLook(patch, op);
    case "setStage":
      return setStage(patch, op);
  }
}

/** AI may write only where the user hasn't. The user can always write. */
function canWrite(current: { by: By } | undefined, by: By): boolean {
  return by === "user" || current?.by !== "user";
}

// ---------- One function per op ----------

function setLines(patch: Patch, op: OpOf<"setLines">) {
  if (patch.doc.lines.length > 0) {
    patch.skip("setLines: doc already has lines");
    return;
  }

  patch.doc.lines = op.lines;
  for (const line of op.lines) {
    patch.lines.set(line.id, line);
    for (const word of line.words) patch.words.set(word.id, word);
  }
  patch.changed = true;
}

function setProsody(patch: Patch, op: OpOf<"setProsody">) {
  for (const { id, prosody } of op.words) {
    const word = patch.words.get(id);
    if (!word) continue;
    word.prosody = prosody;
    patch.changed = true;
  }

  for (const { id, loudZ, pitchZ } of op.lines) {
    const line = patch.lines.get(id);
    if (!line) continue;
    line.loudZ = loudZ;
    line.pitchZ = pitchZ;
    patch.changed = true;
  }
}

const STYLE_FIELDS = ["emphasis", "color", "bold", "scale", "solo", "stretch"] as const;

function setWordStyle(patch: Patch, op: OpOf<"setWordStyle">) {
  for (const id of op.wordIds) {
    const word = patch.words.get(id);
    if (!word) {
      patch.skip(`setWordStyle: no word ${id}`);
      continue;
    }

    for (const field of STYLE_FIELDS) {
      const value = op.style[field];
      if (value === undefined) continue;

      if (!canWrite(word.style[field], op.by)) {
        patch.skip(`${id}.${field} was set by the user`);
        continue;
      }

      if (value === null) {
        delete word.style[field];
      } else {
        (word.style as Record<string, unknown>)[field] = { value, by: op.by };
      }
      patch.changed = true;
    }
  }
}

function setWordText(patch: Patch, op: OpOf<"setWordText">) {
  const word = patch.words.get(op.wordId);
  if (!word) {
    patch.skip(`setWordText: no word ${op.wordId}`);
    return;
  }
  if (op.by === "ai") {
    patch.skip("setWordText: only the user can change the transcript");
    return;
  }

  word.text = op.text;
  patch.changed = true;
}

function setLineEmotion(patch: Patch, op: OpOf<"setLineEmotion">) {
  for (const id of op.lineIds) {
    const line = patch.lines.get(id);
    if (!line) {
      patch.skip(`setLineEmotion: no line ${id}`);
      continue;
    }
    if (!canWrite(line.emotion, op.by)) {
      patch.skip(`${id}.emotion was set by the user`);
      continue;
    }

    line.emotion = { value: op.emotion, by: op.by };
    patch.changed = true;
  }
}

function setPosition(patch: Patch, op: OpOf<"setPosition">) {
  if (!canWrite(patch.doc.style.position, op.by)) {
    patch.skip("position was set by the user");
    return;
  }

  patch.doc.style.position = { value: op.position, by: op.by };
  patch.changed = true;
}

function setLinePosition(patch: Patch, op: OpOf<"setLinePosition">) {
  for (const id of op.lineIds) {
    const line = patch.lines.get(id);
    if (!line) {
      patch.skip(`setLinePosition: no line ${id}`);
      continue;
    }
    if (!canWrite(line.position, op.by)) {
      patch.skip(`${id}.position was set by the user`);
      continue;
    }

    if (op.position === null) delete line.position;
    else line.position = { value: op.position, by: op.by };
    patch.changed = true;
  }
}

function setAccent(patch: Patch, op: OpOf<"setAccent">) {
  patch.doc.style.accent = op.color;
  patch.changed = true;
}

function setLook(patch: Patch, op: OpOf<"setLook">) {
  patch.doc.style.look = changeLook(patch.doc.style.look, op.look ?? {});
  patch.changed = true;
}

function setStage(patch: Patch, op: OpOf<"setStage">) {
  patch.doc.stages[op.stage] = op.status;
  patch.changed = true;
}

// ---------- Helpers ----------

export function allWords(doc: CaptionDoc): Word[] {
  return doc.lines.flatMap((line) => line.words);
}
