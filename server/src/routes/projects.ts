// Upload a video (starts analysis) and read a project back.
import crypto from "node:crypto";
import path from "node:path";
import { Router, type Request } from "express";
import multer from "multer";
import { DEFAULT_STYLE, type CaptionDoc } from "@captionit/shared";
import { checkGroqKey } from "../ai/groq";
import { createProject, enqueue, listEdits, type ProjectRow } from "../db";
import { projectDir } from "../env";
import { HttpError, requireProject } from "./http";

export const projectRoutes = Router();

// ---------- Upload ----------

const MAX_UPLOAD_BYTES = 500 * 1024 * 1024;
const VIDEO_EXTENSION = /\.(mp4|mov|m4v|webm|mkv)$/i;

type UploadRequest = Request & { projectId?: string };

/** The project ID is made before the file is saved, so the file goes straight into the project's folder. */
const upload = multer({
  storage: multer.diskStorage({
    destination: (req: UploadRequest, _file, cb) => {
      req.projectId ??= crypto.randomBytes(6).toString("hex");
      cb(null, projectDir(req.projectId));
    },
    filename: (_req, file, cb) => {
      const extension = path.extname(file.originalname).toLowerCase() || ".mp4";
      cb(null, "original" + extension);
    },
  }),
  limits: { fileSize: MAX_UPLOAD_BYTES },
  fileFilter: (_req, file, cb) => {
    const isVideo = file.mimetype.startsWith("video/") || VIDEO_EXTENSION.test(file.originalname);
    cb(null, isVideo);
  },
});

projectRoutes.post("/", upload.single("video"), (req: UploadRequest, res) => {
  if (!req.file || !req.projectId) throw new HttpError(400, "Upload a video file (mp4, mov, webm).");

  // Optional: the creator's own Groq key (checked beforehand with /groq-key/check). Empty = shared key.
  const groqKey = typeof req.body?.groqKey === "string" ? req.body.groqKey.trim().slice(0, 200) || null : null;
  createProject(req.projectId, req.file.path, emptyDoc(), groqKey);
  enqueue(req.projectId, "analyze");
  res.json({ id: req.projectId });
});

// ---------- Checking a creator's Groq key before upload ----------

projectRoutes.post("/groq-key/check", async (req, res) => {
  const key = String(req.body?.key ?? "").trim();
  if (!key) throw new HttpError(400, "Paste your Groq API key.");
  const error = await checkGroqKey(key);
  if (error) throw new HttpError(400, error);
  res.json({ ok: true });
});

/** The doc before analysis: no lines yet; the worker fills in the video size and captions. */
function emptyDoc(): CaptionDoc {
  return {
    version: 1,
    video: { src: "", width: 1080, height: 1920, fps: 30, duration: 1 },
    lines: [],
    style: structuredClone(DEFAULT_STYLE),
    stages: { transcript: "pending", prosody: "pending", emotion: "pending" },
  };
}

// ---------- Read ----------

projectRoutes.get("/:id", (req, res) => {
  res.json(toPublic(requireProject(req)));
});

projectRoutes.get("/:id/edits", (req, res) => {
  res.json(listEdits(req.params.id));
});

/** What the editor sees: no file paths, and the export as one object. */
function toPublic(project: ProjectRow) {
  const exportDone = project.export_status === "done";
  return {
    id: project.id,
    status: project.status,
    error: project.error,
    doc: project.doc,
    timings: project.timings,
    export: {
      status: project.export_status,
      progress: project.export_progress,
      version: project.export_version,
      error: project.export_error,
      url: exportDone ? `/api/projects/${project.id}/download` : null,
    },
  };
}
