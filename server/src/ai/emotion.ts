// Labels each caption line with an emotion, from its words plus how it was said
// (line loudness/pitch vs the speaker's average, from prosody.py).
// Same prompt as the test in model-compare/.
//
// The model doesn't give the same label every time: on identical input about a quarter of lines
// changed between runs (docs/benchmark-report.md). So it is asked VOTES times in parallel and a
// line keeps a label only if every answer agrees. A line the model can't call consistently is
// left neutral rather than animated with a guess.
import { EMOTIONS, type CaptionDoc, type Emotion, type Op } from "@captionit/shared";
import { chat, fn, parseArgs } from "./groq";

const SYSTEM_PROMPT = `You label the emotion of each caption line in a short Hinglish/English video.
Each line has the text plus loudness and pitch as z-scores against the speaker's own average (0 = normal, +2 = much louder/higher, -1 = quieter/lower).
Use both the words and the voice numbers. Read the lines as one continuous video: context from nearby lines matters (sarcasm, build-up).
Most lines in a normal video are neutral or calm; use strong emotions only when the words or voice clearly show them.
Call label_emotions once with a label for every line.`;

const TOOLS = [
  fn("label_emotions", "Give one emotion label per line.", {
    labels: {
      type: "array",
      items: {
        type: "object",
        properties: {
          line_id: { type: "string" },
          emotion: { type: "string", enum: [...EMOTIONS] },
        },
        required: ["line_id", "emotion"],
        additionalProperties: false,
      },
    },
  }, ["labels"]),
];

interface Label {
  line_id: string;
  emotion: string;
}

/** How many times the model is asked; a label is kept only when all answers agree. */
const VOTES = 3;
/** With fewer successful answers than this, there's nothing to compare, so the stage fails. */
const MIN_ANSWERS = 2;

/** Returns one setLineEmotion op per emotion. They are AI ops, so they never overwrite the user's choices. */
export async function labelEmotions(doc: CaptionDoc): Promise<Op[]> {
  const input = describeLines(doc);
  const attempts = await Promise.allSettled(Array.from({ length: VOTES }, () => askOnce(input)));
  const answers = attempts.flatMap((a) => (a.status === "fulfilled" ? [a.value] : []));
  if (answers.length < MIN_ANSWERS) {
    const firstError = attempts.find((a) => a.status === "rejected") as PromiseRejectedResult | undefined;
    throw firstError?.reason ?? new Error("emotion model gave no answers");
  }
  return groupByEmotion(doc, agreedLabels(doc, answers));
}

/** One run of the model: a label per line id. */
export async function askOnce(input: string): Promise<Map<string, string>> {
  const result = await chat(
    [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: input },
    ],
    TOOLS,
    { toolChoice: "required" },
  );
  const labels: Label[] = result.toolCalls.flatMap((call) => parseArgs(call).labels ?? []);
  return new Map(labels.map((label) => [label.line_id, label.emotion]));
}

/** Every line gets a label: the answers' label if they all agree, otherwise neutral. */
export function agreedLabels(doc: CaptionDoc, answers: Map<string, string>[]): Label[] {
  return doc.lines.map((line) => {
    const votes = answers.map((answer) => answer.get(line.id));
    const allAgree = votes.every((vote) => vote !== undefined && vote === votes[0]);
    return { line_id: line.id, emotion: allAgree ? votes[0]! : "neutral" };
  });
}

/** One line per caption line: `l3: "text" (loudness 0.4, pitch -1.2)`. */
export function describeLines(doc: CaptionDoc): string {
  const format = (n?: number) => (n === undefined ? "n/a" : n.toFixed(1));
  return doc.lines
    .map((line) => {
      const text = line.words.map((w) => w.text).join(" ");
      return `${line.id}: "${text}" (loudness ${format(line.loudZ)}, pitch ${format(line.pitchZ)})`;
    })
    .join("\n");
}

function groupByEmotion(doc: CaptionDoc, labels: Label[]): Op[] {
  const lineIdsByEmotion = new Map<Emotion, string[]>();

  for (const { line_id, emotion } of labels) {
    const validEmotion = EMOTIONS.includes(emotion as Emotion);
    const lineExists = doc.lines.some((line) => line.id === line_id);
    if (!validEmotion || !lineExists) continue;

    const ids = lineIdsByEmotion.get(emotion as Emotion) ?? [];
    ids.push(line_id);
    lineIdsByEmotion.set(emotion as Emotion, ids);
  }

  return [...lineIdsByEmotion].map(([emotion, lineIds]): Op => ({
    op: "setLineEmotion",
    lineIds,
    emotion,
    by: "ai",
  }));
}
