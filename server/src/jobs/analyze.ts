// The analyze job: video -> playable copy + transcript (plain captions) -> emphasis -> emotion.
// Each stage saves a patch as soon as it finishes, so the editor shows captions progressively.
import path from "node:path";
import { buildLines, type Op, type StageStatus } from "@captionit/shared";
import { labelEmotions } from "../ai/emotion";
import { transcribe } from "../ai/sarvam";
import { addTiming, getProject, patchDoc, setStatus, setVideo, type Job, type ProjectRow } from "../db";
import { projectDir } from "../env";
import { ensurePlayable, extractPcm, probe, type VideoInfo } from "../media/ffmpeg";
import { analyzeProsody } from "../media/prosody";
import { log, timed } from "./log";

const MAX_DURATION_SECONDS = 180;

type Stage = "transcript" | "prosody" | "emotion";

function stage(name: Stage, status: StageStatus): Op {
  return { op: "setStage", stage: name, status };
}

export async function analyze(job: Job) {
  const id = job.project_id;
  const project = getProject(id);
  if (!project) throw new Error("project not found");
  const started = performance.now();

  patchDoc(id, [stage("transcript", "running")]);
  const info = await checkVideo(project.original_file);

  // Video conversion and transcription run at the same time.
  const [, pcmFile] = await Promise.all([
    prepareVideo(project, info),
    transcribeAudio(job, project),
  ]);
  addTiming(id, "captionsVisible", performance.now() - started);

  // The next two stages are extras: if one fails, the captions still work without it.
  await addEmphasis(job, pcmFile);
  await addEmotions(job);

  addTiming(id, "total", performance.now() - started);
  setStatus(id, "ready");
  log(job, `ready in ${((performance.now() - started) / 1000).toFixed(1)}s`);
}

/** Called when the job throws: mark the project failed, and the transcript stage if captions never arrived. */
export function markAnalyzeFailed(job: Job, message: string) {
  const id = job.project_id;
  setStatus(id, "failed", message);

  const hasCaptions = (getProject(id)?.doc.lines.length ?? 0) > 0;
  patchDoc(id, [stage("transcript", hasCaptions ? "done" : "failed")]);
}

// ---------- Stages ----------

async function checkVideo(file: string): Promise<VideoInfo> {
  const info = await probe(file);
  if (!info.hasAudio) throw new Error("This video has no audio track.");
  if (info.duration > MAX_DURATION_SECONDS) throw new Error("Videos up to 3 minutes are supported.");
  return info;
}

/** Converts the upload for the browser if needed, and saves its size, fps and duration. */
async function prepareVideo(project: ProjectRow, info: VideoInfo) {
  const id = project.id;
  await timed(id, "video", async () => {
    const file = await ensurePlayable(project.original_file, info, projectDir(id));
    setVideo(id, {
      src: `/media/${id}/${path.basename(file)}`,
      width: info.width,
      height: info.height,
      fps: info.fps,
      duration: info.duration,
    });
  });
}

/** Transcribes the audio and saves the caption lines. Returns the PCM file for the prosody stage. */
async function transcribeAudio(job: Job, project: ProjectRow): Promise<string> {
  const id = project.id;
  const pcm = await timed(id, "audio", () => extractPcm(project.original_file, projectDir(id)));
  const words = await timed(id, "transcribe", () => transcribe(pcm.samples));
  if (words.length === 0) throw new Error("No speech found in this video.");

  patchDoc(id, [
    { op: "setLines", lines: buildLines(words) },
    stage("transcript", "done"),
    stage("prosody", "running"),
  ]);
  log(job, `transcript: ${words.length} words`);
  return pcm.file;
}

/** Emphasis and elongation per word, from loudness and pitch (python/prosody.py). */
async function addEmphasis(job: Job, pcmFile: string) {
  const id = job.project_id;
  try {
    const ops = await timed(id, "prosody", () => analyzeProsody(currentDoc(id), pcmFile));
    patchDoc(id, [...ops, stage("prosody", "done"), stage("emotion", "running")]);
  } catch (e) {
    log(job, `prosody failed: ${(e as Error).message}`);
    patchDoc(id, [stage("prosody", "failed"), stage("emotion", "running")]);
  }
}

/** An emotion per line (uses the prosody numbers when present). Never overwrites the user's choices. */
async function addEmotions(job: Job) {
  const id = job.project_id;
  try {
    const ops = await timed(id, "emotion", () => labelEmotions(currentDoc(id)));
    const result = patchDoc(id, [...ops, stage("emotion", "done")]);
    if (result.skipped.length > 0) log(job, `kept user choices: ${result.skipped.join("; ")}`);
  } catch (e) {
    log(job, `emotion failed: ${(e as Error).message}`);
    patchDoc(id, [stage("emotion", "failed")]);
  }
}

/** The doc as saved now: the user may have edited it while earlier stages ran. */
function currentDoc(id: string) {
  return getProject(id)!.doc;
}
