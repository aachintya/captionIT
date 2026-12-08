#!/usr/bin/env node
// Cuts the spoken style instruction off the start of each generated clip.
// It finds where the script's first word starts in Sarvam's word timings (run transcribe.mjs first).
//   node trim-clips.mjs deal-excited cooking-music rant-english
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
for (const name of process.argv.slice(2)) {
  const firstWord = fs.readFileSync(path.join(here, "clips", `${name}.txt`), "utf8").trim().split(/\s+/)[0].replace(/\W/g, "").toLowerCase();
  const { words } = JSON.parse(fs.readFileSync(path.join(here, "results", "transcripts", name, "sarvam-translit.json"), "utf8"));
  const hit = words.find((w) => w.text.replace(/\W/g, "").toLowerCase() === firstWord && w.start != null);
  if (!hit) { console.log(`${name}: couldn't find "${firstWord}", left as is`); continue; }
  const cut = Math.max(0, hit.start - 0.2);
  const src = path.join(here, "clips", `${name}.mp4`);
  const tmp = path.join(here, "results", "tmp", `${name}.trimmed.mp4`);
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-ss", String(cut), "-i", src, "-c:v", "libx264", "-preset", "veryfast", "-c:a", "aac", tmp]);
  fs.renameSync(tmp, src);
  console.log(`${name}: cut the first ${cut.toFixed(2)}s`);
}
