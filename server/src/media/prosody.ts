// Runs python/prosody.py (JSON in on stdin, JSON out on stdout) to measure how each word was said.
import { spawn } from "node:child_process";
import type { CaptionDoc, Op } from "@captionit/shared";
import { PROSODY_SCRIPT, PYTHON } from "../env";
import { SAMPLE_RATE } from "./audio";

interface ProsodyOutput {
  words: { id: string; loudZ: number; pitchZ: number; emphasis: number; elongated: boolean }[];
  lines: { id: string; loudZ: number; pitchZ: number }[];
}

/** Returns a patch that adds emphasis/elongation to words and loudness/pitch to lines. */
export async function analyzeProsody(doc: CaptionDoc, pcmFile: string): Promise<Op[]> {
  const input = {
    pcm: pcmFile,
    sample_rate: SAMPLE_RATE,
    lines: doc.lines.map((line) => ({
      id: line.id,
      words: line.words.map(({ id, text, start, end }) => ({ id, text, start, end })),
    })),
  };

  const output = await runPython<ProsodyOutput>(input);

  return [
    {
      op: "setProsody",
      words: output.words.map(({ id, ...prosody }) => ({ id, prosody })),
      lines: output.lines,
    },
  ];
}

function runPython<T>(input: unknown): Promise<T> {
  return new Promise((resolve, reject) => {
    const child = spawn(PYTHON, [PROSODY_SCRIPT], { stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";

    child.stdout.on("data", (data) => (stdout += data));
    child.stderr.on("data", (data) => (stderr += data));
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(`prosody.py exited ${code}: ${stderr.slice(-500)}`));
        return;
      }
      try {
        resolve(JSON.parse(stdout));
      } catch {
        reject(new Error(`prosody.py returned bad JSON: ${stdout.slice(0, 200)}`));
      }
    });

    child.stdin.end(JSON.stringify(input));
  });
}
