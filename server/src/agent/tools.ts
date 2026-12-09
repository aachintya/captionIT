// The tools the edit model can call.
//
// Each tool has one zod schema. It is used twice:
//   1. as the JSON schema sent to the model (so the model knows what to send), and
//   2. to check what the model actually sent, before any of it reaches the edit functions.
// The model's output is untrusted input: wrong types, missing fields, bad JSON or unknown IDs
// become an error message that goes back to the model, never an exception or a bad edit.
import { z } from "zod";
import {
  EMOTIONS,
  POSITIONS,
  allWords,
  normalizeColor,
  type CaptionDoc,
  type Op,
  type StyleChange,
} from "@captionit/shared";
import type { Tool, ToolCall } from "../ai/groq";

const MIN_SCALE = 0.5;
const MAX_SCALE = 2.2;
const MAX_OPTIONS = 6;

// ---------- Tool inputs ----------

const WordStyleInput = z.object({
  word_ids: z.array(z.string()).min(1),
  word_text: z.string().describe("The word as the creator said it, e.g. 'free'. Used to double-check the IDs."),
  color: z.string().optional().describe("Hex colour, e.g. #FFD400"),
  bold: z.boolean().optional(),
  scale: z.number().optional().describe("Size multiplier. 1 is normal, 1.3 is 30% bigger, 0.85 smaller."),
  solo: z
    .boolean()
    .optional()
    .describe("true = while the word is said, show it on its own, big, instead of the line. false = back in the line."),
  stretch: z
    .boolean()
    .optional()
    .describe("true = draw the word stretched while it's said, e.g. 'bhai' reads 'bhaaai'. false = normal spelling."),
  reset: z
    .boolean()
    .optional()
    .describe("true = remove colour/bold/size/solo/stretch from these words (back to default)."),
});

const LineEmotionInput = z.object({
  line_ids: z.array(z.string()).min(1),
  emotion: z.enum(EMOTIONS),
});

const PositionInput = z.object({
  position: z.enum(POSITIONS),
});

const LinePositionInput = z.object({
  line_ids: z.array(z.string()).min(1),
  position: z.enum([...POSITIONS, "default"]).describe("'default' = back to where the other captions are."),
});

const HighlightColorInput = z.object({
  color: z.string().describe("Hex colour"),
});

const ClarificationInput = z.object({
  question: z.string().min(1),
  options: z
    .array(z.string())
    .optional()
    .describe("Short answers the creator can tap, e.g. 'pehla free (line 1)'."),
  about: z
    .string()
    .optional()
    .describe("In a command with several parts: only the part this question is about, e.g. 'free ko yellow karo'."),
});

const TOOL_INPUTS = {
  set_word_style: WordStyleInput,
  set_line_emotion: LineEmotionInput,
  set_position: PositionInput,
  set_line_position: LinePositionInput,
  set_highlight_color: HighlightColorInput,
  ask_clarification: ClarificationInput,
};

type ToolName = keyof typeof TOOL_INPUTS;

const DESCRIPTIONS: Record<ToolName, string> = {
  set_word_style: "Style one or more words. Pass only the fields to change.",
  set_line_emotion: "Set the emotion (and so the animation) of one or more lines.",
  set_position: "Move all captions on screen.",
  set_line_position: "Move only these lines on screen; every other line stays where it is.",
  set_highlight_color: "Change the colour used for automatically emphasised words.",
  ask_clarification: "Ask the creator a question instead of editing, when the command is ambiguous.",
};

/** A tool call whose arguments passed their schema: `input` is fully typed. */
export type CheckedCall = {
  [Name in ToolName]: { name: Name; input: z.infer<(typeof TOOL_INPUTS)[Name]> };
}[ToolName];

type EditCall = Exclude<CheckedCall, { name: "ask_clarification" }>;

/** The tool list sent to the model, generated from the schemas above. */
export const TOOLS: Tool[] = (Object.keys(TOOL_INPUTS) as ToolName[]).map((name) => {
  const { $schema, ...parameters } = z.toJSONSchema(TOOL_INPUTS[name]);
  return { type: "function", function: { name, description: DESCRIPTIONS[name], parameters } };
});

// ---------- Checking what the model sent ----------

/** Either the call with typed input, or an error to show the model so it can try again. */
export type CheckResult = { call: CheckedCall; error?: undefined } | { call?: undefined; error: string };

export function checkToolCall(call: ToolCall): CheckResult {
  const name = call.function.name;
  if (!(name in TOOL_INPUTS)) return { error: `unknown tool ${name}` };

  let args: unknown;
  try {
    args = JSON.parse(call.function.arguments || "{}");
  } catch {
    return { error: "arguments were not valid JSON" };
  }

  // Wrong types and missing required fields are errors; unknown extra fields are dropped.
  const parsed = TOOL_INPUTS[name as ToolName].safeParse(args);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((issue) => {
      const field = issue.path.join(".") || "arguments";
      return `${field}: ${issue.message}`;
    });
    return { error: `bad arguments for ${name}: ${problems.join("; ")}` };
  }
  return { call: { name, input: parsed.data } as CheckedCall };
}

// ---------- Turning a checked call into an op ----------

/** Either a valid op, or an error the model is shown so it can try again. */
export type ToolOutcome = { op: Op; error?: undefined } | { op?: undefined; error: string };

/** What a checked call does to the doc: an op, or the error to show the model. */
export function outcomeOf(doc: CaptionDoc, checked: CheckResult): ToolOutcome {
  if (checked.error !== undefined) return { error: checked.error };
  // The agent loop answers clarifications before it gets here.
  if (checked.call.name === "ask_clarification") return { error: "ask_clarification is not an edit" };
  return toOp(doc, checked.call);
}

function toOp(doc: CaptionDoc, call: EditCall): ToolOutcome {
  switch (call.name) {
    case "set_word_style":
      return wordStyleOp(doc, call.input);
    case "set_line_emotion":
      return lineEmotionOp(doc, call.input);
    case "set_position":
      return { op: { op: "setPosition", position: call.input.position, by: "user" } };
    case "set_line_position":
      return linePositionOp(doc, call.input);
    case "set_highlight_color":
      return accentOp(call.input);
  }
}

export function toClarification(input: z.infer<typeof ClarificationInput>) {
  const options = (input.options ?? []).slice(0, MAX_OPTIONS);
  return { question: input.question, options, about: input.about };
}

function wordStyleOp(doc: CaptionDoc, input: z.infer<typeof WordStyleInput>): ToolOutcome {
  const words = resolveWords(doc, input.word_ids, input.word_text);
  if (words.error) return { error: words.error };

  const style: StyleChange = {};
  if (input.reset) {
    Object.assign(style, { emphasis: null, color: null, bold: null, scale: null, solo: null, stretch: null });
  }
  if (input.color !== undefined) {
    const color = normalizeColor(input.color);
    if (!color) return { error: `unknown colour "${input.color}", use a hex code` };
    style.color = color;
  }
  if (input.bold !== undefined) {
    style.bold = input.bold;
  }
  if (input.scale !== undefined) {
    style.scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, input.scale));
  }
  if (input.solo !== undefined) {
    style.solo = input.solo;
  }
  if (input.stretch !== undefined) {
    style.stretch = input.stretch;
  }

  if (Object.keys(style).length === 0) {
    return { error: "nothing to change: pass color, bold, scale, solo, stretch or reset" };
  }
  return { op: { op: "setWordStyle", wordIds: words.ids, style, by: "user" } };
}

function lineEmotionOp(doc: CaptionDoc, input: z.infer<typeof LineEmotionInput>): ToolOutcome {
  const unknown = input.line_ids.filter((id) => !doc.lines.some((line) => line.id === id));
  if (unknown.length > 0) return { error: `no such line(s): ${unknown.join(", ")}` };

  return { op: { op: "setLineEmotion", lineIds: input.line_ids, emotion: input.emotion, by: "user" } };
}

function linePositionOp(doc: CaptionDoc, input: z.infer<typeof LinePositionInput>): ToolOutcome {
  const unknown = input.line_ids.filter((id) => !doc.lines.some((line) => line.id === id));
  if (unknown.length > 0) return { error: `no such line(s): ${unknown.join(", ")}` };

  const position = input.position === "default" ? null : input.position;
  return { op: { op: "setLinePosition", lineIds: input.line_ids, position, by: "user" } };
}

function accentOp(input: z.infer<typeof HighlightColorInput>): ToolOutcome {
  const color = normalizeColor(input.color);
  if (!color) return { error: `unknown colour "${input.color}", use a hex code` };
  return { op: { op: "setAccent", color, by: "user" } };
}

// ---------- Checking word IDs ----------

/** Lowercase, no accents or punctuation, so "Free!" matches "free". */
function normalizeWord(text: string): string {
  return text.toLowerCase().normalize("NFKD").replace(/[^a-z0-9ऀ-ॿ]/g, "");
}

/**
 * Checks each ID against the word the creator named. If the model picked a neighbour
 * ("hai" next to "free"), it is moved to the matching word on the same line.
 */
function resolveWords(doc: CaptionDoc, wordIds: string[], wordText: string): { ids: string[]; error?: string } {
  const wordById = new Map(allWords(doc).map((w) => [w.id, w]));
  const lineByWordId = new Map(doc.lines.flatMap((line) => line.words.map((w) => [w.id, line] as const)));

  const target = normalizeWord(wordText);
  // word_text can be a phrase ("bilkul free"); only single words can be checked.
  const isSingleWord = target !== "" && !/\s/.test(wordText.trim());

  const resolved: string[] = [];
  for (const id of wordIds) {
    const word = wordById.get(id);
    if (!word) return { ids: [], error: `no word ${id}` };

    if (!isSingleWord || normalizeWord(word.text) === target) {
      resolved.push(id);
      continue;
    }

    const neighbour = lineByWordId.get(id)!.words.find((w) => normalizeWord(w.text) === target);
    if (!neighbour) return { ids: [], error: `${id} is "${word.text}", not "${wordText}"` };
    resolved.push(neighbour.id);
  }
  return { ids: [...new Set(resolved)] };
}
