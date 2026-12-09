// Commands with several edits ("free ko yellow karo aur last line ko upar karo"), as a LangGraph
// workflow. It can stop to ask "kaunsa free?" and carry on when the creator answers, even after a
// page reload or an API restart: LangGraph saves the state after every step (data/edit-graph.db),
// one thread per project.
//
//   plan ──► ask ──► resolve ──► save
//     │       ▲         │
//     │       └─────────┘   the answer raised another question
//     └─────────────────────► save   nothing to ask
//
// What's left to do is in the state:
//   ready     the edits already understood: held, not saved, so the preview doesn't change
//   question  what was asked, and `about`: the part of the command it is about
// `save` checks every held edit against the latest captions, then saves them all in one patch.
//
// Simple commands ("is line ko upar karo") don't come here: see routes/commands.ts.
import path from "node:path";
import { Annotation, Command, END, START, StateGraph, interrupt } from "@langchain/langgraph";
import { SqliteSaver } from "@langchain/langgraph-checkpoint-sqlite";
import { allWords, type CaptionDoc, type Op } from "@captionit/shared";
import { getProject, patchDoc } from "../db";
import { DATA_DIR } from "../env";
import { runCommand, type HistoryTurn } from ".";
import { NOT_UNDERSTOOD, describeOps, listOps } from "./reply";

/** An answer can raise another question ("kaunsa?" again); after this many, save what's clear. */
const MAX_QUESTIONS = 2;
const CANCELLED = "Theek hai, kuch nahi badla.";

// ---------- State ----------

/** An edit, with the text of every word or line it targets as it was when the creator spoke. */
interface HeldEdit {
  op: Op;
  targets: Record<string, string>; // word or line ID → its text then
}

interface Question {
  text: string;
  options: string[];
  about: string; // the part of the command the question is about, e.g. "free ko yellow karo"
}

/** What the creator sent back. (LangGraph refuses an empty resume value, so cancelling is an object too.) */
type Reply = { text: string } | { cancelled: true };

/** What the route sends back and records in the edit history. */
export interface MultiEditResult {
  reply: string;
  ops: Op[]; // saved
  skipped: string[];
  question?: string;
  options?: string[];
  /** While a question is open: the edits that will be saved with the answer. */
  waiting?: string[];
}

const EditState = Annotation.Root({
  projectId: Annotation<string>,
  command: Annotation<string>,
  /** The line on screen when the command was given: what "is line" meant then. */
  currentLineId: Annotation<string | undefined>,
  ready: Annotation<HeldEdit[]>,
  question: Annotation<Question | undefined>,
  questionsAsked: Annotation<number>,
  /** The creator's answer; null = they cancelled. */
  answer: Annotation<string | null | undefined>,
  result: Annotation<MultiEditResult | undefined>,
});
type State = typeof EditState.State;

// ---------- Steps ----------

/** Runs the whole command once. Clear parts become held edits; an unclear part becomes a question. */
async function plan(state: State): Promise<Partial<State>> {
  const doc = latestDoc(state.projectId);
  const run = await runCommand(doc, state.command, [], state.currentLineId, { keepClearEdits: true });
  let ops = run.ops;

  let question: Question | undefined;
  if (run.question) {
    let about = run.about ?? state.command;

    // The model usually asks without also making the clear part's calls, so the rest of the
    // command ("last line ko upar karo") runs on its own, like a simple command.
    const rest = ops.length === 0 ? withoutPart(state.command, about) : undefined;
    if (rest) {
      const restRun = await runCommand(doc, rest, [], state.currentLineId);
      ops = restRun.ops;
    }
    // If nothing else was understood, the question is about the whole command.
    if (ops.length === 0) about = state.command;
    question = { text: run.question, options: run.options ?? [], about };
  }
  // Every field is set: the thread is reused for the project's next command.
  return { ready: hold(doc, ops), question, questionsAsked: 0, answer: undefined, result: undefined };
}

/** Pauses the graph until the creator answers. The state is saved, so this survives a reload. */
function ask(state: State): Partial<State> {
  const reply = interrupt<Question, Reply>(state.question!);
  return { answer: "text" in reply ? reply.text : null, questionsAsked: state.questionsAsked + 1 };
}

/** Runs only the unclear part again, with the question and answer as context. */
async function resolve(state: State): Promise<Partial<State>> {
  const doc = latestDoc(state.projectId);
  const asked = state.question!;
  const history: HistoryTurn[] = [
    { role: "user", content: asked.about },
    { role: "assistant", content: asked.text },
  ];
  const run = await runCommand(doc, state.answer!, history, state.currentLineId);

  const ready = [...state.ready, ...hold(doc, run.ops)];
  if (run.question && state.questionsAsked < MAX_QUESTIONS) {
    return { ready, question: { text: run.question, options: run.options ?? [], about: asked.about } };
  }
  return { ready, question: undefined };
}

/** Saves every held edit whose words and lines are still as they were, in one patch. */
function save(state: State): Partial<State> {
  if (state.answer === null) return { result: { reply: CANCELLED, ops: [], skipped: [] } };

  const doc = latestDoc(state.projectId);
  const current = targetTexts(doc);
  const stillMatch = state.ready.filter((edit) =>
    Object.entries(edit.targets).every(([id, text]) => current.get(id) === text),
  );
  const ops = unique(stillMatch.map((edit) => edit.op));
  const saved = ops.length > 0 ? patchDoc(state.projectId, ops) : undefined;

  let reply = ops.length > 0 ? describeOps(doc, ops) : NOT_UNDERSTOOD;
  const changed = state.ready.length - stillMatch.length;
  if (changed > 0) reply += ` (${changed} edit chhod diya: woh caption tab se badal gaya, dobara bolo)`;
  return { result: { reply, ops, skipped: saved?.skipped ?? [] } };
}

// ---------- The graph ----------

const graph = new StateGraph(EditState)
  .addNode("plan", plan)
  .addNode("ask", ask)
  .addNode("resolve", resolve)
  .addNode("save", save)
  .addEdge(START, "plan")
  .addConditionalEdges("plan", (state) => (state.question ? "ask" : "save"))
  .addConditionalEdges("ask", (state) => (state.answer === null ? "save" : "resolve"))
  .addConditionalEdges("resolve", (state) => (state.question ? "ask" : "save"))
  .addEdge("save", END)
  .compile({ checkpointer: SqliteSaver.fromConnString(path.join(DATA_DIR, "edit-graph.db")) });

function threadOf(projectId: string) {
  return { configurable: { thread_id: `project:${projectId}` } };
}

// ---------- Used by routes/commands.ts ----------

/** Starts a multi-edit command. Saves it, or returns a question and holds the clear parts. */
export async function startMultiEdit(projectId: string, command: string, currentLineId?: string) {
  await graph.invoke({ projectId, command, currentLineId }, threadOf(projectId));
  return outcome(projectId);
}

/** Answers the open question (null cancels it); the held edits are saved with the answer's. */
export async function answerQuestion(projectId: string, answer: string | null) {
  const thread = threadOf(projectId);
  const reply: Reply = answer === null ? { cancelled: true } : { text: answer };
  try {
    await graph.invoke(new Command({ resume: reply }), thread);
  } catch (e) {
    // The answer couldn't be worked out (e.g. the model was rate limited). Go back to asking, with the
    // held edits still held, so the creator can answer again once the error clears.
    const snapshot = await graph.getState(thread);
    if (snapshot.next.includes("resolve")) {
      const asked = (snapshot.values as State).questionsAsked;
      await graph.updateState(thread, { answer: undefined, questionsAsked: asked - 1 }, "plan");
    }
    throw e;
  }
  return outcome(projectId);
}

/** The question this project's command is waiting on, if any: also what the editor shows after a reload. */
export async function openQuestion(projectId: string): Promise<MultiEditResult | undefined> {
  const snapshot = await graph.getState(threadOf(projectId));
  if (!snapshot.next.includes("ask")) return undefined;

  const state = snapshot.values as State;
  const question = state.question!;
  return {
    reply: question.text,
    question: question.text,
    options: question.options,
    waiting: listOps(latestDoc(projectId), state.ready.map((edit) => edit.op)),
    ops: [],
    skipped: [],
  };
}

async function outcome(projectId: string): Promise<MultiEditResult> {
  const open = await openQuestion(projectId);
  if (open) return open;
  const snapshot = await graph.getState(threadOf(projectId));
  return (snapshot.values as State).result!;
}

// ---------- Helpers ----------

function latestDoc(projectId: string): CaptionDoc {
  const project = getProject(projectId);
  if (!project) throw new Error(`no project ${projectId}`);
  return project.doc;
}

/** Text of every word and line by ID: a held edit only applies if its targets still read the same. */
function targetTexts(doc: CaptionDoc): Map<string, string> {
  const texts = new Map(allWords(doc).map((w) => [w.id, w.text]));
  for (const line of doc.lines) texts.set(line.id, line.words.map((w) => w.text).join(" "));
  return texts;
}

function hold(doc: CaptionDoc, ops: Op[]): HeldEdit[] {
  const texts = targetTexts(doc);
  return ops.map((op) => {
    const ids = "wordIds" in op ? op.wordIds : "lineIds" in op ? op.lineIds : [];
    return { op, targets: Object.fromEntries(ids.map((id) => [id, texts.get(id) ?? ""])) };
  });
}

/**
 * The command without the part a question is about, or undefined if that part isn't in it word for word.
 * "free ko yellow karo aur last line ko upar karo" without "free ko yellow karo" → "last line ko upar karo"
 */
function withoutPart(command: string, part: string): string | undefined {
  const at = command.toLowerCase().indexOf(part.toLowerCase().trim());
  if (at < 0 || part.trim() === "") return undefined;

  const rest = command.slice(0, at) + " " + command.slice(at + part.trim().length);
  const joiner = /^[\s,.!?]*(aur|and|phir|then|also|plus)?[\s,.!?]*|[\s,.!?]*(aur|and|phir|then|also|plus)?[\s,.!?]*$/gi;
  return rest.replace(joiner, "").trim() || undefined;
}

/** The answer can repeat a held edit ("pehla free" plus the line again): save each once. */
function unique(ops: Op[]): Op[] {
  const seen = new Set<string>();
  return ops.filter((op) => {
    const key = JSON.stringify(op);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
