// Editing: typed commands, spoken commands, and direct edits from the editor's buttons.
import { Router, type Request } from "express";
import multer from "multer";
import type { Op } from "@captionit/shared";
import { runCommand, type HistoryTurn } from "../agent";
import { transcribe } from "../ai/sarvam";
import { addEdit, patchDoc } from "../db";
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

/** Runs a command through the agent, applies its ops, and records it in the edit history. */
async function runAndSave(req: Request, command: string, source: "typed" | "voice", history: HistoryTurn[]) {
  const project = requireProject(req);
  requireCaptions(project);
  const currentLineId = typeof req.body?.currentLineId === "string" ? req.body.currentLineId : undefined;

  const started = performance.now();
  const result = await runCommand(project.doc, command, history, currentLineId);
  const applied = result.ops.length > 0 ? patchDoc(project.id, result.ops) : undefined;
  const ms = Math.round(performance.now() - started);

  const { reply, question, options, ops } = result;
  addEdit(project.id, command, source, { reply, question, options, ops }, ms);

  return {
    reply,
    question,
    options,
    skipped: applied?.skipped ?? [],
    ms,
    doc: applied?.doc ?? project.doc,
  };
}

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
