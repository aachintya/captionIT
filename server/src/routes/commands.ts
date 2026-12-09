// Editing: typed commands, spoken commands, and direct edits from the editor's buttons.
import { Router, type Request } from "express";
import multer from "multer";
import type { CaptionDoc, Op } from "@captionit/shared";
import { MULTI_PART, runCommand, type HistoryTurn } from "../agent";
import { answerQuestion, openQuestion, startMultiEdit } from "../agent/multiEdit";
import { withGroqKey } from "../ai/groq";
import { transcribe } from "../ai/sarvam";
import { addEdit, getProject, patchDoc } from "../db";
import { SAMPLE_RATE } from "../media/audio";
import { decodeToPcm } from "../media/ffmpeg";
import { HttpError, requireCaptions, requireProject } from "./http";

export const commandRoutes = Router();

const MAX_COMMAND_LENGTH = 500;
const MIN_RECORDING_SECONDS = 0.3;
const MAX_RECORDING_BYTES = 10 * 1024 * 1024;

/** Ops the editor may send directly. Everything else (lines, prosody, stages) comes from the worker. */
const UI_OPS = new Set<Op["op"]>(["setWordStyle", "setWordText", "setLineEmotion", "setPosition", "setLinePosition", "setAccent", "setLook"]);

// ---------- Typed command ----------

commandRoutes.post("/:id/command", async (req, res) => {
  const command = String(req.body?.command ?? "").trim().slice(0, MAX_COMMAND_LENGTH);
  if (!command) throw new HttpError(400, "Empty command");

  const history = Array.isArray(req.body?.history) ? req.body.history : [];
  res.json(await runAndSave(req, command, "typed", history));
});

// ---------- Spoken command ----------

const recording = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_RECORDING_BYTES } });

/** Transcribed with Sarvam (the same Hinglish model as the captions), then run like a typed command. */
commandRoutes.post("/:id/voice", recording.single("audio"), async (req, res) => {
  if (!req.file) throw new HttpError(400, "No audio");

  const started = performance.now();
  const samples = await decodeToPcm(req.file.buffer);
  if (samples.length < SAMPLE_RATE * MIN_RECORDING_SECONDS) throw new HttpError(400, "Recording too short");

  const words = await transcribe(samples);
  const heard = words.map((w) => w.text).join(" ").trim();
  const sttMs = Math.round(performance.now() - started);

  if (!heard) {
    res.json({ heard: "", reply: "Kuch sunai nahi diya, dobara bolo?", sttMs });
    return;
  }

  // Multipart form fields are strings, so the history arrives as JSON text.
  const history = req.body?.history ? JSON.parse(req.body.history) : [];
  const result = await runAndSave(req, heard, "voice", history);
  res.json({ heard, sttMs, ...result });
});

/**
 * Runs a command, applies its ops, and records it in the edit history. Three paths:
 *  - a multi-edit command is waiting on a question: this command is the answer (agent/multiEdit.ts)
 *  - a command with several parts ("... aur ..."): the multi-edit graph, which can ask and wait
 *  - anything else, including the answer to a simple command's question: one agent run, saved here
 */
async function runAndSave(req: Request, command: string, source: "typed" | "voice", history: HistoryTurn[]) {
  const project = requireProject(req);
  requireCaptions(project);
  const currentLineId = typeof req.body?.currentLineId === "string" ? req.body.currentLineId : undefined;

  const started = performance.now();
  const result = await withGroqKey(project.groq_key, () => route(project.id, project.doc, command, history, currentLineId));
  const ms = Math.round(performance.now() - started);

  const { reply, question, options, ops, waiting } = result;
  addEdit(project.id, command, source, { reply, question, options, ops }, ms);

  return { reply, question, options, waiting, skipped: result.skipped, ms, doc: getProject(project.id)!.doc };
}

async function route(projectId: string, doc: CaptionDoc, command: string, history: HistoryTurn[], currentLineId?: string) {
  if (await openQuestion(projectId)) return answerQuestion(projectId, command);

  // History means this answers a simple command's question, which that command's path handles.
  if (history.length === 0 && MULTI_PART.test(command)) return startMultiEdit(projectId, command, currentLineId);

  const result = await runCommand(doc, command, history, currentLineId);
  const applied = result.ops.length > 0 ? patchDoc(projectId, result.ops) : undefined;
  return { ...result, skipped: applied?.skipped ?? [], waiting: undefined };
}

// ---------- A multi-edit command's open question ----------

/** Shown again when the editor loads, so a question survives a page reload. */
commandRoutes.get("/:id/question", async (req, res) => {
  res.json((await openQuestion(requireProject(req).id)) ?? {});
});

/** Drops the question and the edits waiting with it. */
commandRoutes.delete("/:id/question", async (req, res) => {
  const project = requireProject(req);
  if (!(await openQuestion(project.id))) throw new HttpError(404, "No open question");
  res.json(await withGroqKey(project.groq_key, () => answerQuestion(project.id, null)));
});

// ---------- Direct edits (buttons, fixing a word's spelling) ----------

commandRoutes.patch("/:id/doc", (req, res) => {
  const ops: Op[] = Array.isArray(req.body?.ops) ? req.body.ops : [];
  const allAllowed = ops.length > 0 && ops.every((op) => UI_OPS.has(op?.op));
  if (!allAllowed) throw new HttpError(400, "Bad ops");

  // Everything coming from the editor is the user's choice.
  const userOps = ops.map((op) => ("by" in op ? { ...op, by: "user" } : op)) as Op[];
  const result = patchDoc(req.params.id, userOps);
  addEdit(req.params.id, JSON.stringify(ops), "ui", { reply: "", ops: userOps }, 0);

  res.json({ doc: result.doc, skipped: result.skipped });
});
