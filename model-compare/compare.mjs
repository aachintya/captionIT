#!/usr/bin/env node
// Runs the same Hinglish edit commands and emotion lines through each model and scores them.
//
//   node compare.mjs                      all models in models.json, 3 runs each
//   node compare.mjs --models gpt-oss-20b,gemini-3.6-flash --runs 1
//   node compare.mjs --only edits         (or --only emotion)
//   node compare.mjs --list               show which model IDs each provider offers your key
//   node compare.mjs --mock               no API calls: checks the scoring with fake answers

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const readJson = (f) => JSON.parse(fs.readFileSync(path.join(here, f), "utf8"));

loadEnv(path.join(here, ".env"));
const args = parseArgs(process.argv.slice(2));
const config = readJson("models.json");
const captions = readJson("captions.json");
const editCases = readJson("edit-cases.json");
const emotionCases = readJson("emotion-cases.json");

// Declared up here because the main code below runs before the rest of the file is reached.
const HUES = { yellow: [40, 70], red: [345, 15], green: [75, 165] };
const COLOR_HEX = { yellow: "#FFD400", red: "#FF3B30", green: "#34C759" };
const lastCallAt = {};
const EMOTIONS = ["neutral", "calm", "happy", "excited", "surprised", "sad", "angry", "sarcastic"];

// ---------- Prompts and tools (the same for every model) ----------

const captionText = captions.lines
  .map((l) => `${l.id}: ` + l.words.map(([id, t]) => `${t}[${id}]`).join(" "))
  .join("\n");

const EDIT_SYSTEM = `You edit captions for a short video. The creator gives commands in Hinglish or English.
Turn each command into tool calls. Use only the word and line IDs shown in the captions.

Rules:
- If the command names a word that appears more than once and doesn't say which one (for example "dono", "doosra", "pehli line mein", "last wala"), call ask_clarification and list each occurrence with its line. Don't edit anything.
- If a named word isn't in the captions, call ask_clarification. Don't guess a similar word.
- If the command says "this line" / "is line" without naming which line, call ask_clarification.
- "dono", "sab", "saari", "both", "all" mean every matching word or line.
- Lines are numbered from the top: pehli/first = l0. "last line" is the bottom line.
- Colors are hex codes, for example yellow #FFD400, red #FF3B30, green #34C759.
- One command can need several tool calls. Make all of them in this reply.

Captions (word[ID]):
${captionText}`;

const fn = (name, description, properties, required) => ({
  type: "function",
  function: { name, description, parameters: { type: "object", properties, required, additionalProperties: false } },
});

const EDIT_TOOLS = [
  fn("set_word_style", "Style one or more words.", {
    word_ids: { type: "array", items: { type: "string" }, minItems: 1 },
    color: { type: "string", description: "Hex color, e.g. #FFD400" },
    bold: { type: "boolean" },
    scale: { type: "number", description: "Size multiplier. 1 is normal, 1.3 is 30% bigger." },
  }, ["word_ids"]),
  fn("set_line_emotion", "Set the emotion (and so the animation) of one or more lines.", {
    line_ids: { type: "array", items: { type: "string" }, minItems: 1 },
    emotion: { type: "string", enum: EMOTIONS },
  }, ["line_ids", "emotion"]),
  fn("set_position", "Move all captions on screen.", {
    position: { type: "string", enum: ["top", "middle", "bottom"] },
  }, ["position"]),
  fn("ask_clarification", "Ask the creator a question instead of editing, when the command is ambiguous.", {
    question: { type: "string" },
    options: { type: "array", items: { type: "string" } },
  }, ["question"]),
];

const EMOTION_SYSTEM = `You label the emotion of each caption line in a short Hinglish/English video.
Each line has the text plus loudness and pitch as z-scores against the speaker's own average (0 = normal, +2 = much louder/higher, -1 = quieter/lower).
Use both the words and the voice numbers. Call label_emotions once with a label for every line.`;

const EMOTION_TOOLS = [
  fn("label_emotions", "Give one emotion label per line.", {
    labels: {
      type: "array",
      items: {
        type: "object",
        properties: { line_id: { type: "string" }, emotion: { type: "string", enum: EMOTIONS } },
        required: ["line_id", "emotion"],
        additionalProperties: false,
      },
    },
  }, ["labels"]),
];

const emotionUserText = emotionCases.lines
  .map((l) => `${l.id}: "${l.text}" (loudness ${l.loudness}, pitch ${l.pitch})`)
  .join("\n");

// ---------- Main ----------

if (args.list) {
  await listModels();
  process.exit(0);
}

let models = args.mock
  ? [{ name: "mock-perfect", provider: "mock" }, { name: "mock-wrong", provider: "mock" }]
  : config.models;
if (args.models) {
  const wanted = args.models.split(",");
  models = models.filter((m) => wanted.includes(m.name));
}

const report = [];
for (const m of models) {
  if (m.provider !== "mock" && !process.env[config.providers[m.provider].keyEnv]) {
    console.log(`Skipping ${m.name}: ${config.providers[m.provider].keyEnv} is not set in .env`);
    continue;
  }
  console.log(`\n=== ${m.name} ===`);
  const r = { model: m.name, editRuns: [], emotionRuns: [], latencies: [], tokens: 0, errors: 0, rateLimited: 0 };

  for (let run = 1; run <= args.runs; run++) {
    if (args.only !== "emotion") {
      const results = [];
      for (const c of editCases) {
        const res = await safeCall(m, r, EDIT_SYSTEM, c.command, EDIT_TOOLS, () => mockEdit(m, c));
        const verdict = res.error ? { pass: false, reason: `error: ${res.error}` } : scoreEdit(c.expect, res.calls);
        results.push({ id: c.id, command: c.command, ...verdict, ms: res.ms, calls: res.calls, text: res.text });
        console.log(`  run ${run} ${verdict.pass ? "PASS" : "FAIL"} ${c.id.padEnd(20)} ${String(res.ms ?? "-").padStart(6)}ms ${verdict.pass ? "" : verdict.reason}`);
      }
      r.editRuns.push(results);
    }
    if (args.only !== "edits") {
      const res = await safeCall(m, r, EMOTION_SYSTEM, emotionUserText, EMOTION_TOOLS, () => mockEmotion(m));
      const verdict = res.error ? { correct: 0, wrong: [`error: ${res.error}`] } : scoreEmotion(res.calls);
      r.emotionRuns.push({ ...verdict, ms: res.ms, calls: res.calls });
      console.log(`  run ${run} emotion ${verdict.correct}/${emotionCases.lines.length} ${String(res.ms ?? "-").padStart(6)}ms ${verdict.wrong.join(", ")}`);
    }
  }
  report.push(r);
}

if (!report.length) {
  console.log("\nNothing ran. Add keys to .env (see .env.example) or use --mock.");
  process.exit(0);
}
printSummary(report);
const outFile = path.join(here, "results", `${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, JSON.stringify(report, null, 2));
console.log(`\nFull answers saved to ${path.relative(process.cwd(), outFile)}`);

// ---------- Calling a model ----------

async function safeCall(m, r, system, user, tools, mock) {
  if (m.provider === "mock") return { calls: mock(), ms: 0 };
  try {
    const res = await callModel(m, system, user, tools, r);
    r.latencies.push(res.ms);
    r.tokens += res.tokens;
    return res;
  } catch (e) {
    r.errors++;
    return { error: e.message.slice(0, 200), calls: [] };
  }
}

async function callModel(m, system, user, tools, r) {
  const p = config.providers[m.provider];
  for (let attempt = 1; ; attempt++) {
    // Space out requests so we stay inside the free-tier per-minute limit.
    const wait = (lastCallAt[m.provider] ?? 0) + p.minIntervalMs - Date.now();
    if (wait > 0) await sleep(wait);
    lastCallAt[m.provider] = Date.now();

    // Some OpenAI models (e.g. gpt-6.2-sol) only allow tools with reasoning on the Responses API.
    const useResponses = m.api === "responses";
    const { reasoning_effort, ...rest } = m.params ?? {};
    const body = useResponses
      ? {
          model: m.model,
          instructions: system,
          input: user,
          tools: tools.map((t) => ({ type: "function", ...t.function })),
          tool_choice: "auto",
          ...(reasoning_effort ? { reasoning: { effort: reasoning_effort } } : {}),
          ...rest,
        }
      : {
          model: m.model,
          messages: [{ role: "system", content: system }, { role: "user", content: user }],
          tools,
          tool_choice: "auto",
          ...m.params,
        };

    const started = performance.now();
    const resp = await fetch(`${p.baseUrl}/${useResponses ? "responses" : "chat/completions"}`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${process.env[p.keyEnv]}` },
      signal: AbortSignal.timeout(60_000), // give up on a single answer after a minute
      body: JSON.stringify(body),
    });
    const ms = Math.round(performance.now() - started);

    // 429 = over our limit; 500/503 = provider overloaded. Both usually clear up after a short wait.
    if ([429, 500, 503].includes(resp.status) && attempt <= 3) {
      if (resp.status === 429) r.rateLimited++;
      const retryAfter = Number(resp.headers.get("retry-after")) || 15 * attempt;
      console.log(`    HTTP ${resp.status}, waiting ${retryAfter}s`);
      await sleep(retryAfter * 1000);
      continue;
    }
    if (!resp.ok) throw new Error(`HTTP ${resp.status} ${(await resp.text()).replace(/\s+/g, " ")}`);

    const data = await resp.json();
    if (useResponses) {
      const out = data.output ?? [];
      const calls = out
        .filter((o) => o.type === "function_call")
        .map((o) => ({ name: o.name, args: parseJson(o.arguments) }));
      const text = out
        .filter((o) => o.type === "message")
        .flatMap((o) => o.content ?? [])
        .map((c) => c.text ?? "")
        .join("");
      return { calls, text, ms, tokens: data.usage?.total_tokens ?? 0 };
    }
    const msg = data.choices?.[0]?.message ?? {};
    const calls = (msg.tool_calls ?? []).map((tc) => ({
      name: tc.function?.name,
      args: parseJson(tc.function?.arguments),
    }));
    return { calls, text: msg.content ?? "", ms, tokens: data.usage?.total_tokens ?? 0 };
  }
}

async function listModels() {
  for (const [name, p] of Object.entries(config.providers)) {
    const key = process.env[p.keyEnv];
    if (!key) { console.log(`${name}: ${p.keyEnv} not set`); continue; }
    const resp = await fetch(`${p.baseUrl}/models`, { headers: { authorization: `Bearer ${key}` } });
    if (!resp.ok) { console.log(`${name}: HTTP ${resp.status}`); continue; }
    const ids = ((await resp.json()).data ?? []).map((d) => d.id.replace(/^models\//, ""));
    console.log(`${name}: ${ids.join(", ")}`);
    for (const m of config.models.filter((m) => m.provider === name)) {
      console.log(`  ${ids.includes(m.model) ? "ok     " : "MISSING"} ${m.model}`);
    }
  }
}

// ---------- Scoring ----------

function scoreEdit(expect, calls) {
  if (!calls.length) return { pass: false, reason: "no tool call (answered in text)" };
  const asked = calls.filter((c) => c.name === "ask_clarification");
  const edits = mergeCalls(calls.filter((c) => c.name !== "ask_clarification"));

  if (expect === "clarify") {
    if (asked.length && !edits.length) return { pass: true };
    return { pass: false, reason: asked.length ? "asked but also edited" : `edited instead of asking: ${describe(edits)}` };
  }
  if (asked.length) return { pass: false, reason: `asked instead of editing: "${asked[0].args?.question ?? ""}"` };

  const unused = [...edits];
  for (const exp of expect) {
    const i = unused.findIndex((c) => opMatches(exp, c));
    if (i === -1) return { pass: false, reason: `missing ${exp.tool} ${JSON.stringify(exp)}; got ${describe(edits)}` };
    unused.splice(i, 1);
  }
  if (unused.length) return { pass: false, reason: `extra edits: ${describe(unused)}` };
  return { pass: true };
}

// A model may style w5 and w21 in two separate calls; treat that the same as one call with both IDs.
function mergeCalls(calls) {
  const groups = new Map();
  for (const c of calls) {
    const { word_ids, line_ids, ...rest } = c.args ?? {};
    const key = c.name + JSON.stringify(Object.keys(rest).sort().map((k) => [k, rest[k]]));
    const g = groups.get(key) ?? { name: c.name, args: { ...rest } };
    if (word_ids) g.args.word_ids = [...(g.args.word_ids ?? []), ...word_ids];
    if (line_ids) g.args.line_ids = [...(g.args.line_ids ?? []), ...line_ids];
    groups.set(key, g);
  }
  return [...groups.values()];
}

function opMatches(exp, call) {
  const a = call.args ?? {};
  if (exp.tool !== call.name) return false;
  if (exp.word_ids && !sameSet(exp.word_ids, a.word_ids)) return false;
  if (exp.line_ids && !sameSet(exp.line_ids, a.line_ids)) return false;
  if (exp.color && !colorMatches(exp.color, a.color)) return false;
  if (exp.bold && a.bold !== true) return false;
  if (exp.scale === ">1" && !(typeof a.scale === "number" && a.scale > 1)) return false;
  if (exp.emotion && String(a.emotion).toLowerCase() !== exp.emotion) return false;
  if (exp.position && String(a.position).toLowerCase() !== exp.position) return false;
  return true;
}

function scoreEmotion(calls) {
  const call = calls.find((c) => c.name === "label_emotions");
  const got = new Map((call?.args?.labels ?? []).map((l) => [l.line_id, String(l.emotion).toLowerCase()]));
  const wrong = [];
  for (const l of emotionCases.lines) {
    if (!l.accept.includes(got.get(l.id))) wrong.push(`${l.id}=${got.get(l.id) ?? "none"} (want ${l.accept.join("/")})`);
  }
  return { correct: emotionCases.lines.length - wrong.length, wrong };
}

function colorMatches(name, value) {
  if (typeof value !== "string") return false;
  const v = value.trim().toLowerCase();
  if (v.includes(name)) return true;
  const hsl = hexToHsl(v);
  if (!hsl || !HUES[name] || hsl.s < 0.4 || hsl.l < 0.25 || hsl.l > 0.8) return false;
  const [lo, hi] = HUES[name];
  return lo <= hi ? hsl.h >= lo && hsl.h <= hi : hsl.h >= lo || hsl.h <= hi;
}

function hexToHsl(hex) {
  let m = hex.replace("#", "");
  if (m.length === 3) m = [...m].map((c) => c + c).join("");
  if (!/^[0-9a-f]{6}$/.test(m)) return null;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(m.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  if (!d) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  return { h, s, l };
}

// ---------- Mock answers (for --mock) ----------

function mockEdit(m, c) {
  if (m.name === "mock-wrong") return [{ name: "set_position", args: { position: "bottom" } }];
  if (c.expect === "clarify") return [{ name: "ask_clarification", args: { question: "Which one?" } }];
  return c.expect.map(({ tool, color, scale, ...rest }) => ({
    name: tool,
    args: { ...rest, ...(color && { color: COLOR_HEX[color] }), ...(scale && { scale: 1.3 }) },
  }));
}
function mockEmotion(m) {
  return [{
    name: "label_emotions",
    args: { labels: emotionCases.lines.map((l) => ({ line_id: l.id, emotion: m.name === "mock-wrong" ? "neutral" : l.accept[0] })) },
  }];
}

// ---------- Summary ----------

function printSummary(report) {
  const rows = report.map((r) => {
    const editTotal = r.editRuns.flat();
    const passed = editTotal.filter((x) => x.pass).length;
    const clarify = editTotal.filter((x) => editCases.find((c) => c.id === x.id).expect === "clarify");
    const emoTotal = r.emotionRuns.length * emotionCases.lines.length;
    const lat = [...r.latencies].sort((a, b) => a - b);
    return {
      model: r.model,
      "edits right": editTotal.length ? `${passed}/${editTotal.length} (${pct(passed, editTotal.length)})` : "-",
      "asked when it should": clarify.length ? `${clarify.filter((x) => x.pass).length}/${clarify.length}` : "-",
      "emotions right": emoTotal ? `${r.emotionRuns.reduce((s, x) => s + x.correct, 0)}/${emoTotal}` : "-",
      "median ms": lat.length ? lat[Math.floor(lat.length / 2)] : "-",
      "p90 ms": lat.length ? lat[Math.min(lat.length - 1, Math.floor(lat.length * 0.9))] : "-",
      tokens: r.tokens,
      errors: r.errors,
      "429s": r.rateLimited,
    };
  });
  console.log("\n");
  console.table(rows);

  // Commands that failed in any run, so you can see where each model goes wrong.
  for (const r of report) {
    const fails = r.editRuns.flat().filter((x) => !x.pass);
    if (!fails.length) continue;
    console.log(`\n${r.model} failures:`);
    for (const f of fails) console.log(`  ${f.id}: "${f.command}" -> ${f.reason}`);
  }
}

// ---------- Helpers ----------

function describe(calls) {
  return calls.map((c) => `${c.name}(${JSON.stringify(c.args)})`).join(", ") || "nothing";
}
function sameSet(a, b) {
  if (!Array.isArray(b)) return false;
  const sa = new Set(a), sb = new Set(b);
  return sa.size === sb.size && [...sa].every((x) => sb.has(x));
}
function pct(a, b) { return `${Math.round((100 * a) / b)}%`; }
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
function parseJson(s) { try { return JSON.parse(s); } catch { return { _unparsed: s }; } }

function parseArgs(argv) {
  const out = { runs: 3 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--mock") out.mock = true;
    else if (a === "--list") out.list = true;
    else if (a === "--runs") out.runs = Number(argv[++i]);
    else if (a === "--models") out.models = argv[++i];
    else if (a === "--only") out.only = argv[++i];
    else { console.error(`Unknown option ${a}`); process.exit(1); }
  }
  return out;
}

function loadEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && m[2] && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}
