// Turns one analysed project into the landing page demo: copies its video to web/public/demo/
// and writes its captions plus one real voice edit to web/src/landing/demo.json.
//
//   npx tsx src/scripts/export-demo.ts <project id> ["free ko akela bada dikhao"]
//
// The edit is run through the real edit agent (it needs GROQ_API_KEY) on the project's captions,
// but nothing is saved to the project: the landing page applies the recorded ops itself.
import fs from "node:fs";
import path from "node:path";
import { runCommand } from "../agent";
import { getProject } from "../db";
import { ROOT, projectDir } from "../env";

const DEFAULT_COMMAND = "free ko akela bada dikhao";

const [projectId, command = DEFAULT_COMMAND] = process.argv.slice(2);
const project = projectId ? getProject(projectId) : undefined;
if (!project) throw new Error(`Usage: export-demo.ts <project id> [command]. No project "${projectId ?? ""}".`);
if (project.doc.stages.emotion !== "done") throw new Error("That project hasn't finished analysis yet.");

const publicDir = path.join(ROOT, "web/public/demo");
const outJson = path.join(ROOT, "web/src/landing/demo.json");
fs.mkdirSync(publicDir, { recursive: true });
fs.copyFileSync(path.join(projectDir(project.id), "original.mp4"), path.join(publicDir, "reel.mp4"));

// The demo shows the AI's captions as analysed; drop the creator's own edits and export settings.
const doc = { ...project.doc, video: { ...project.doc.video, src: "/demo/reel.mp4" } };

const result = await runCommand(doc, command);
if (result.question) throw new Error(`The agent asked "${result.question}" instead of editing; try a clearer command.`);
if (result.ops.length === 0) throw new Error("The agent made no edit for that command.");

const wordIds = result.ops.flatMap((op) => (op.op === "setWordStyle" ? op.wordIds : []));
const word = doc.lines.flatMap((line) => line.words).find((w) => wordIds.includes(w.id));
if (!word) throw new Error("The edit didn't change a word, so there's no moment to replay.");

const demo = {
  source: { projectId: project.id, exportedAt: new Date().toISOString() },
  doc,
  voiceEdit: { command, reply: result.reply, ops: result.ops, wordId: word.id },
};
fs.mkdirSync(path.dirname(outJson), { recursive: true });
fs.writeFileSync(outJson, JSON.stringify(demo, null, 1) + "\n");

console.log(`video  → ${path.relative(ROOT, publicDir)}/reel.mp4`);
console.log(`demo   → ${path.relative(ROOT, outJson)}`);
console.log(`edit   → "${command}": ${result.reply} (word "${word.text}" at ${word.start.toFixed(2)}s)`);
