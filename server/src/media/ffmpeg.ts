// Video and audio conversion with ffprobe/ffmpeg.
import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { SAMPLE_RATE } from "./audio";

const run = promisify(execFile);

/** ffmpeg arguments that output 16 kHz mono 16-bit PCM. */
const PCM_OUTPUT = ["-vn", "-ac", "1", "-ar", String(SAMPLE_RATE), "-f", "s16le"];

// ---------- Inspecting a video ----------

export interface VideoInfo {
  width: number; // as displayed, after rotation
  height: number;
  fps: number;
  duration: number; // seconds
  codec: string;
  rotation: number; // degrees, from phone metadata
  hasAudio: boolean;
}

export async function probe(file: string): Promise<VideoInfo> {
  const { stdout } = await run("ffprobe", [
    "-v", "error",
    "-print_format", "json",
    "-show_streams",
    "-show_format",
    file,
  ]);
  const info = JSON.parse(stdout);
  const video = info.streams.find((s: any) => s.codec_type === "video");
  if (!video) throw new Error("This file has no video track.");

  const rotation = readRotation(video);
  const sideways = Math.abs(rotation) % 180 === 90;

  return {
    width: sideways ? video.height : video.width,
    height: sideways ? video.width : video.height,
    fps: readFps(video),
    duration: Number(info.format.duration ?? video.duration),
    codec: video.codec_name,
    rotation,
    hasAudio: info.streams.some((s: any) => s.codec_type === "audio"),
  };
}

/** Phones store rotation either as side data or (older files) as a "rotate" tag. */
function readRotation(video: any): number {
  const sideData = video.side_data_list?.find((d: any) => d.rotation !== undefined);
  return Number(sideData?.rotation ?? video.tags?.rotate ?? 0);
}

/** Frame rate as a whole number between 15 and 60 (ffprobe gives a fraction like "30000/1001"). */
function readFps(video: any): number {
  const [num, den] = String(video.avg_frame_rate || video.r_frame_rate || "30/1").split("/").map(Number);
  const fps = den ? num / den : 30;
  return Math.min(60, Math.max(15, Math.round(fps || 30)));
}

// ---------- Converting ----------

/**
 * Makes sure the browser can play the video (H.264 MP4, rotation applied) and returns
 * the file to use. Phone uploads are often HEVC .mov, which Chrome can't always play.
 */
export async function ensurePlayable(input: string, info: VideoInfo, outDir: string): Promise<string> {
  const isMp4 = /\.(mp4|m4v)$/i.test(input);
  const alreadyPlayable = info.codec === "h264" && isMp4 && info.rotation === 0;
  if (alreadyPlayable) return input;

  const output = path.join(outDir, "video.mp4");
  await run("ffmpeg", [
    "-y", "-loglevel", "error",
    "-i", input,
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-pix_fmt", "yuv420p",
    "-c:a", "aac", "-b:a", "160k",
    "-movflags", "+faststart", // lets the browser start playing before the whole file loads
    output,
  ]);
  return output;
}

/** Writes the video's audio as raw PCM to `outDir/audio.s16le` and returns the file and samples. */
export async function extractPcm(input: string, outDir: string): Promise<{ file: string; samples: Int16Array }> {
  const file = path.join(outDir, "audio.s16le");
  await run("ffmpeg", ["-y", "-loglevel", "error", "-i", input, ...PCM_OUTPUT, file]);
  const buffer = fs.readFileSync(file);
  return { file, samples: toSamples(buffer) };
}

/** Converts an in-memory recording (e.g. the browser's webm voice command) to PCM samples. */
export function decodeToPcm(input: Buffer): Promise<Int16Array> {
  return new Promise((resolve, reject) => {
    const ffmpeg = spawn("ffmpeg", ["-loglevel", "error", "-i", "pipe:0", ...PCM_OUTPUT, "pipe:1"]);
    const output: Buffer[] = [];
    let errors = "";

    ffmpeg.stdout.on("data", (data) => output.push(data));
    ffmpeg.stderr.on("data", (data) => (errors += data));
    ffmpeg.on("error", reject);
    ffmpeg.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(`Couldn't read the recording: ${errors.slice(-200)}`));
        return;
      }
      resolve(toSamples(Buffer.concat(output)));
    });

    // ffmpeg may close its input early on a bad file; the close handler above reports that.
    ffmpeg.stdin.on("error", () => {});
    ffmpeg.stdin.end(input);
  });
}

function toSamples(buffer: Buffer): Int16Array {
  return new Int16Array(buffer.buffer, buffer.byteOffset, Math.floor(buffer.byteLength / 2));
}
