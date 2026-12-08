#!/usr/bin/env node
// Transcribes the same clips with Sarvam and Groq Whisper and compares them.
//
//   node transcribe.mjs clips/reel1.mp4 clips/reel2.mp4
//   node transcribe.mjs clips/*.mp4 --engines sarvam-translit,groq-v3
//   node transcribe.mjs clips-real/*.mp4 --out results/transcripts-real   (keeps results apart)
//
// Optional: put the correct transcript in Roman Hinglish next to a clip (clips/reel1.txt)
// and the script also reports word error rate against it.
//
// Needs ffmpeg for clips over 30 seconds (Sarvam's limit per request) and for video files.
// Results go to results/transcripts/<clip>/ (or --out <dir>): one JSON per engine plus compare.md to read side by side.

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
loadEnv(path.join(here, ".env"));

// Nudges Whisper towards Roman-script Hinglish instead of Devanagari or an English translation.
const WHISPER_PROMPT = "haan yaar, aaj ka video bahut special hai. kya scene hai, chalo shuru karte hain.";

const ENGINES = {
  "sarvam-translit": { kind: "sarvam", mode: "translit", language: "hi-IN" },
  "sarvam-translit-auto": { kind: "sarvam", mode: "translit", language: "unknown" },
  "groq-v3": { kind: "groq", model: "whisper-large-v3" },
  "groq-turbo": { kind: "groq", model: "whisper-large-v3-turbo" },
};
// Roman Hinglish has no fixed spelling. These pairs are the same word, so they shouldn't count as errors.
const SPELLINGS = {
  yeh: "ye", nahin: "nahi", nhi: "nahi", toh: "to", mai: "main", me: "mein", mei: "mein",
  kyun: "kyu", kyon: "kyu", acha: "accha", achha: "accha", bahot: "bahut", bohot: "bahut", bohut: "bahut",
  isme: "ismein", isse: "isse", hazar: "hazaar", hazār: "hazaar", jaega: "jayega", jaayega: "jayega",
  jaye: "jaaye", jae: "jaaye", hogi: "hogi", gyi: "gayi", gai: "gayi", ok: "okay", hn: "haan", han: "haan",
  dimag: "dimaag", maza: "mazaa", gane: "gaane", pyaz: "pyaaz", pani: "paani", dal: "daal", dalo: "daalo",
  dhania: "dhaniya", kaunsa: "kaunsa", konsa: "kaunsa", dabba: "dabba", dibba: "dabba", khaali: "khali",
};
const SARVAM_MAX_SECONDS = 29; // the API rejects anything over 30s, so chunk a little under

const { files, engines, outRoot } = parseArgs(process.argv.slice(2));
const hasFfmpeg = commandExists("ffmpeg") && commandExists("ffprobe");
const tmpDir = path.join(here, "results", "tmp");
fs.mkdirSync(tmpDir, { recursive: true });

const summary = [];
for (const file of files) {
  const name = path.basename(file, path.extname(file));
  const outDir = path.join(outRoot, name);
  fs.mkdirSync(outDir, { recursive: true });
  const reference = readReference(file);
  console.log(`\n=== ${name} ===`);

  const audio = prepareAudio(file, name);
  const results = [];
  for (const engineName of engines) {
    const engine = ENGINES[engineName];
    const key = engine.kind === "sarvam" ? "SARVAM_API_KEY" : "GROQ_API_KEY";
    if (!process.env[key]) { console.log(`  ${engineName.padEnd(22)} skipped: ${key} not set in .env`); continue; }
    let res;
    try {
      res = engine.kind === "sarvam" ? await sarvam(engine, audio) : await groq(engine, audio);
    } catch (e) {
      console.log(`  ${engineName.padEnd(22)} ERROR ${e.message.slice(0, 200)}`);
      results.push({ engine: engineName, error: e.message });
      continue;
    }
    const m = metrics(res.words, reference);
    results.push({ engine: engineName, ms: res.ms, ...m, transcript: res.words.map((w) => w.text).join(" "), words: res.words });
    fs.writeFileSync(path.join(outDir, `${engineName}.json`), JSON.stringify(res, null, 2));
    console.log(`  ${engineName.padEnd(22)} ${String(res.ms).padStart(6)}ms  words ${m.words}  timed ${m.timedPct}  devanagari ${m.devanagariPct}${m.wer ? `  WER ${m.wer} (strict ${m.werStrict})` : ""}`);
  }
  writeCompare(outDir, name, results, reference);
  summary.push({ clip: name, results: results.map(({ words, transcript, ...rest }) => rest) });
}

fs.writeFileSync(path.join(outRoot, "summary.json"), JSON.stringify(summary, null, 2));
console.log(`\nSide-by-side transcripts: ${path.relative(here, outRoot)}/<clip>/compare.md`);

// ---------- Audio ----------

function prepareAudio(file, name) {
  if (!hasFfmpeg) {
    // Without ffmpeg we can only send the file as it is, and Sarvam needs it to be 30s or less.
    return { full: file, chunks: [{ file, offset: 0 }], note: "sent as-is (ffmpeg not installed)" };
  }
  const wav = path.join(tmpDir, `${name}.wav`);
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", file, "-ac", "1", "-ar", "16000", wav]);
  const duration = Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", wav]).toString());
  const chunks = [];
  for (let start = 0, i = 0; start < duration; start += SARVAM_MAX_SECONDS, i++) {
    const chunk = path.join(tmpDir, `${name}.part${i}.wav`);
    execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", wav, "-ss", String(start), "-t", String(SARVAM_MAX_SECONDS), chunk]);
    chunks.push({ file: chunk, offset: start });
  }
  console.log(`  audio: ${duration.toFixed(1)}s, ${chunks.length} Sarvam chunk(s)`);
  return { full: wav, chunks, duration };
}

// ---------- Engines ----------

async function sarvam(engine, audio) {
  const started = performance.now();
  const words = [];
  // Chunks are sent one after another; in the real app they could go in parallel.
  for (const chunk of audio.chunks) {
    const form = new FormData();
    form.append("file", fileBlob(chunk.file), path.basename(chunk.file));
    form.append("model", "saaras:v4");
    form.append("mode", engine.mode);
    form.append("language_code", engine.language);
    form.append("timestamp_granularity", "word");
    const data = await post("https://api.sarvam.ai/speech-to-text", form, { "api-subscription-key": process.env.SARVAM_API_KEY });
    for (const w of data.words ?? []) {
      words.push({ text: w.text, start: w.start == null ? null : w.start + chunk.offset, end: w.end == null ? null : w.end + chunk.offset });
    }
  }
  return { words, ms: Math.round(performance.now() - started) };
}

async function groq(engine, audio) {
  const form = new FormData();
  form.append("file", fileBlob(audio.full), path.basename(audio.full));
  form.append("model", engine.model);
  form.append("response_format", "verbose_json");
  form.append("timestamp_granularities[]", "word");
  form.append("prompt", WHISPER_PROMPT);
  const started = performance.now();
  const data = await post("https://api.groq.com/openai/v1/audio/transcriptions", form, { authorization: `Bearer ${process.env.GROQ_API_KEY}` });
  const words = (data.words ?? []).map((w) => ({ text: w.word.trim(), start: w.start, end: w.end }));
  return { words, ms: Math.round(performance.now() - started) };
}

async function post(url, form, headers) {
  for (let attempt = 1; ; attempt++) {
    const resp = await fetch(url, { method: "POST", headers, body: form });
    if ([429, 500, 503].includes(resp.status) && attempt <= 3) {
      const wait = Number(resp.headers.get("retry-after")) || 10 * attempt;
      console.log(`    HTTP ${resp.status}, waiting ${wait}s`);
      await new Promise((r) => setTimeout(r, wait * 1000));
      continue;
    }
    if (!resp.ok) throw new Error(`HTTP ${resp.status} ${(await resp.text()).replace(/\s+/g, " ")}`);
    return resp.json();
  }
}

// ---------- Scoring ----------

function metrics(words, reference) {
  const n = words.length;
  const timed = words.filter((w) => w.start != null && w.end != null).length;
  const devanagari = words.filter((w) => /[ऀ-ॿ]/.test(w.text)).length;
  const out = { words: n, timedPct: pct(timed, n), devanagariPct: pct(devanagari, n) };
  if (reference) {
    const hyp = words.map((w) => w.text).join(" ");
    const ref = tokens(reference);
    out.wer = pct(editDistance(ref.map(spelling), tokens(hyp).map(spelling)), ref.length); // ye = yeh, nahi = nahin, ...
    out.werStrict = pct(editDistance(ref, tokens(hyp)), ref.length); // every spelling difference counts
  }
  return out;
}

// Lowercase and drop punctuation so "Hai," and "hai" count as the same word.
function tokens(s) {
  return s.toLowerCase().replace(/[^\p{L}\p{N}\s']/gu, " ").split(/\s+/).filter(Boolean);
}

function spelling(word) {
  return SPELLINGS[word] ?? word;
}

function editDistance(a, b) {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

// ---------- Output ----------

function writeCompare(outDir, name, results, reference) {
  const lines = [`# ${name}`, ""];
  if (reference) lines.push("**Reference**", "", reference.trim(), "");
  lines.push("| Engine | Time | Words timed | Devanagari words | WER | WER (strict spelling) |", "|---|---|---|---|---|---|");
  for (const r of results) {
    lines.push(r.error ? `| ${r.engine} | error | | | | |` : `| ${r.engine} | ${r.ms} ms | ${r.timedPct} | ${r.devanagariPct} | ${r.wer ?? "-"} | ${r.werStrict ?? "-"} |`);
  }
  for (const r of results.filter((r) => !r.error)) lines.push("", `**${r.engine}**`, "", r.transcript || "_(empty)_");
  fs.writeFileSync(path.join(outDir, "compare.md"), lines.join("\n") + "\n");
}

// ---------- Helpers ----------

function fileBlob(file) {
  const types = { ".wav": "audio/wav", ".mp3": "audio/mpeg", ".m4a": "audio/mp4", ".mp4": "video/mp4", ".aiff": "audio/aiff" };
  return new Blob([fs.readFileSync(file)], { type: types[path.extname(file).toLowerCase()] ?? "application/octet-stream" });
}

function readReference(file) {
  const ref = file.replace(/\.[^.]+$/, ".txt");
  return fs.existsSync(ref) ? fs.readFileSync(ref, "utf8") : null;
}

function pct(a, b) { return b ? `${Math.round((100 * a) / b)}%` : "-"; }

function commandExists(cmd) {
  try { execFileSync("which", [cmd], { stdio: "ignore" }); return true; } catch { return false; }
}

function parseArgs(argv) {
  const files = [];
  let engines = Object.keys(ENGINES);
  let outRoot = path.join(here, "results", "transcripts");
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--engines") engines = argv[++i].split(",");
    else if (argv[i] === "--out") outRoot = path.resolve(argv[++i]);
    else files.push(argv[i]);
  }
  const unknown = engines.filter((e) => !ENGINES[e]);
  if (unknown.length) { console.error(`Unknown engine(s): ${unknown.join(", ")}. Choose from ${Object.keys(ENGINES).join(", ")}`); process.exit(1); }
  if (!files.length) { console.error("Give at least one clip, e.g. node transcribe.mjs clips/reel1.mp4"); process.exit(1); }
  const missing = files.filter((f) => !fs.existsSync(f));
  if (missing.length) { console.error(`File(s) not found: ${missing.join(", ")}`); process.exit(1); }
  return { files, engines, outRoot };
}

function loadEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && m[2] && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}
