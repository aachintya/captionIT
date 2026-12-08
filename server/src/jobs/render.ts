// The render job: CaptionDoc -> MP4.
import path from "node:path";
import { addTiming, getProject, setExport, type Job } from "../db";
import { projectDir } from "../env";
import { renderDoc } from "../media/remotion";
import { log } from "./log";

export async function render(job: Job) {
  const id = job.project_id;
  const project = getProject(id);
  if (!project) throw new Error("project not found");

  // Export the doc as it is now; edits made during the render go into the next export.
  const doc = project.doc;
  const outFile = path.join(projectDir(id), `captioned-v${doc.version}.mp4`);

  setExport(id, { export_status: "rendering", export_progress: 0, export_error: null });
  const started = performance.now();

  await renderDoc(doc, outFile, (progress) => setExport(id, { export_progress: progress }));

  const ms = performance.now() - started;
  addTiming(id, "render", ms);
  setExport(id, { export_status: "done", export_progress: 1, export_file: outFile, export_version: doc.version });
  log(job, `rendered v${doc.version} in ${(ms / 1000).toFixed(1)}s`);
}

export function markRenderFailed(job: Job, message: string) {
  setExport(job.project_id, { export_status: "failed", export_error: message });
}
