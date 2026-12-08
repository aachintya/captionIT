// Export: queue a render, then download the MP4 when the worker is done.
import fs from "node:fs";
import { Router } from "express";
import { enqueue, setExport } from "../db";
import { HttpError, requireCaptions, requireProject } from "./http";

export const exportRoutes = Router();

exportRoutes.post("/:id/export", (req, res) => {
  const project = requireProject(req);
  requireCaptions(project);
  if (!project.doc.video.src) throw new HttpError(409, "Captions aren't ready yet.");

  const alreadyRunning = project.export_status === "queued" || project.export_status === "rendering";
  if (!alreadyRunning) {
    setExport(project.id, { export_status: "queued", export_progress: 0, export_error: null });
    enqueue(project.id, "render");
  }
  res.json({ ok: true });
});

exportRoutes.get("/:id/download", (req, res) => {
  const project = requireProject(req);
  const file = project.export_file;
  if (!file || !fs.existsSync(file)) throw new HttpError(404, "No export yet");

  res.download(file, `captionit-${project.id}-v${project.export_version}.mp4`);
});
