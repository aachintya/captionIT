// Turns a typed or spoken command ("free ko yellow karo") into patch ops.
//
// Differences from the plain test in model-compare/:
//  - A short agent loop: the model sees the result of its tool calls, so it can finish
//    multi-part commands ("... aur last line angry") instead of doing only the first part.
//  - Word IDs are checked in code against the word the creator actually said (word_text),
//    because models sometimes pick a neighbouring ID ("hai" instead of "free").
import type { CaptionDoc, Op } from "@captionit/shared";
import { chat, type ChatMessage } from "../ai/groq";
import { systemPrompt } from "./prompt";
import { NOT_UNDERSTOOD, describeOps } from "./reply";
import { TOOLS, checkToolCall, outcomeOf, toClarification } from "./tools";

const MAX_ROUNDS = 3;
const HISTORY_TURNS = 4;

/** Words that usually join two edits in one command: "free ko yellow karo aur last line angry". */
export const MULTI_PART = /\b(aur|and|phir|then|also|plus)\b|,/i;

export type HistoryTurn = { role: "user" | "assistant"; content: string };

export interface AgentResult {
  reply: string;
  ops: Op[];
  question?: string;
  options?: string[];
  /** With a question: the part of the command it is about (keepClearEdits only). */
  about?: string;
  tokens: number;
}

export interface RunOptions {
  /** On a question, return the edits for the clear parts too, instead of dropping them. */
  keepClearEdits?: boolean;
}

/**
 * history: earlier turns of this conversation (e.g. a clarification question and the command before it).
 * currentLineId: the line on screen in the editor, so "is line" can be resolved.
 */
export async function runCommand(
  doc: CaptionDoc,
  command: string,
  history: HistoryTurn[] = [],
  currentLineId?: string,
  { keepClearEdits = false }: RunOptions = {},
): Promise<AgentResult> {
  const lineOnScreen = doc.lines.some((line) => line.id === currentLineId) ? currentLineId : undefined;
  const messages: ChatMessage[] = [
    { role: "system", content: systemPrompt(doc, lineOnScreen, keepClearEdits) },
    ...history.slice(-HISTORY_TURNS),
    { role: "user", content: command },
  ];

  // A second round costs another full prompt (and Groq's free plan allows 8K tokens/min),
  // so it only happens when the command looks like it has several parts, or a tool call failed.
  const isMultiPart = MULTI_PART.test(command);

  const ops: Op[] = [];
  let tokens = 0;

  for (let round = 0; round < MAX_ROUNDS; round++) {
    const response = await chat(messages, TOOLS);
    tokens += response.tokens;
    if (response.toolCalls.length === 0) break;

    messages.push({ role: "assistant", content: response.content, tool_calls: response.toolCalls });

    // Check every call's arguments against its schema before anything is applied.
    const checked = response.toolCalls.map(checkToolCall);

    const clarification = checked.find((result) => result.call?.name === "ask_clarification")?.call;
    if (clarification?.name === "ask_clarification") {
      const { question, options, about } = toClarification(clarification.input);
      // A question replaces any edits from this command: the creator hasn't decided yet.
      if (!keepClearEdits) return { reply: question, question, options, ops: [], tokens };

      // Multi-edit flow: keep the edits that were clear, to be saved together after the answer.
      for (const result of checked) {
        if (result.call?.name === "ask_clarification") continue;
        const outcome = outcomeOf(doc, result);
        if (outcome.op) ops.push(outcome.op);
      }
      return { reply: question, question, options, about, ops, tokens };
    }

    let anyFailed = false;
    response.toolCalls.forEach((call, i) => {
      const outcome = outcomeOf(doc, checked[i]);
      if (outcome.op) ops.push(outcome.op);
      if (outcome.error) anyFailed = true;

      const toolResult = outcome.error ? `error: ${outcome.error}` : "applied";
      messages.push({ role: "tool", tool_call_id: call.id, content: toolResult });
    });

    const wantsAnotherRound = anyFailed || (isMultiPart && round === 0);
    if (!wantsAnotherRound) break;
  }

  const reply = ops.length > 0 ? describeOps(doc, ops) : NOT_UNDERSTOOD;
  return { reply, ops, tokens };
}
