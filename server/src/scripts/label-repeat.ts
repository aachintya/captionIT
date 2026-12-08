// Runs the emotion labeller several times on one saved project and shows which lines change.
// The input is fixed (same text, same loudness/pitch), so any change comes from the model.
//
//   npx tsx src/scripts/label-repeat.ts <project id> [runs=3]
import { labelEmotions } from "../ai/emotion";
import { getProject } from "../db";

const [projectId, runsArg] = process.argv.slice(2);
const doc = getProject(projectId)?.doc;
if (!doc) throw new Error(`No project ${projectId}`);

const runs: Record<string, string>[] = [];
for (let r = 0; r < Number(runsArg ?? 3); r++) {
  const started = Date.now();
  const labels: Record<string, string> = {};
  for (const op of await labelEmotions(doc)) {
    if (op.op === "setLineEmotion") for (const id of op.lineIds) labels[id] = op.emotion;
  }
  runs.push(labels);
  console.log(`run ${r + 1}: ${((Date.now() - started) / 1000).toFixed(1)}s`);
}

let changed = 0;
console.log(`\nline  ${runs.map((_, i) => `run${i + 1}`.padEnd(10)).join("")} text`);
for (const line of doc.lines) {
  const labels = runs.map((run) => run[line.id] ?? "(none)");
  const differs = new Set(labels).size > 1;
  if (differs) changed++;
  const text = line.words.map((w) => w.text).join(" ");
  console.log(`${differs ? "*" : " "}${line.id.padEnd(5)}${labels.map((l) => l.padEnd(10)).join("")} ${text}`);
}
console.log(`\n${changed} of ${doc.lines.length} lines changed label across ${runs.length} runs`);
