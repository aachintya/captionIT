// Sarvam speech-to-text: saaras:v4, translit mode (Roman Hinglish), Hindi, word timestamps.
// Won the transcription test in model-compare/ (3–4% word error, no Devanagari).
import type { RawWord } from "@captionit/shared";
import { requireKey } from "../env";
import { splitAtPauses, wavFromPcm } from "../media/audio";

const URL = "https://api.sarvam.ai/speech-to-text";
const PARALLEL_REQUESTS = 4;
const RETRY_STATUSES = [429, 500, 503];
const MAX_RETRIES = 3;

interface SarvamWord {
  text: string;
  start: number | null;
  end: number | null;
}

/**
 * Transcribes any length of audio. The REST API takes up to 30 s per request, so the audio
 * is cut at pauses, the pieces are sent a few at a time, and the words are put back in order
 * with each piece's time offset added.
 */
export async function transcribe(samples: Int16Array): Promise<RawWord[]> {
  const chunks = splitAtPauses(samples);
  const wordsPerChunk: RawWord[][] = new Array(chunks.length);

  let nextChunk = 0;
  async function worker() {
    while (nextChunk < chunks.length) {
      const i = nextChunk++;
      const { offset, samples } = chunks[i];
      const words = await transcribeChunk(wavFromPcm(samples));
      wordsPerChunk[i] = words.map((w) => ({ ...w, start: w.start + offset, end: w.end + offset }));
    }
  }

  const workerCount = Math.min(PARALLEL_REQUESTS, chunks.length);
  await Promise.all(Array.from({ length: workerCount }, worker));
  return wordsPerChunk.flat();
}

async function transcribeChunk(wav: Buffer): Promise<RawWord[]> {
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(wav)], { type: "audio/wav" }), "chunk.wav");
  form.append("model", "saaras:v4");
  form.append("mode", "translit");
  form.append("language_code", "hi-IN");
  form.append("timestamp_granularity", "word");

  for (let attempt = 1; ; attempt++) {
    const resp = await fetch(URL, {
      method: "POST",
      headers: { "api-subscription-key": requireKey("SARVAM_API_KEY") },
      body: form,
      signal: AbortSignal.timeout(60_000),
    });

    if (RETRY_STATUSES.includes(resp.status) && attempt <= MAX_RETRIES) {
      const seconds = Number(resp.headers.get("retry-after")) || 2 * attempt;
      await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
      continue;
    }
    if (!resp.ok) {
      throw new Error(`Sarvam HTTP ${resp.status}: ${(await resp.text()).slice(0, 300)}`);
    }

    const data = (await resp.json()) as { transcript?: string; words?: SarvamWord[] };
    return fillMissingTimes(data.words ?? []);
  }
}

/** Occasionally a word comes back without a time; place it between its neighbours. */
function fillMissingTimes(words: SarvamWord[]): RawWord[] {
  const out: RawWord[] = [];

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const previousEnd = out[out.length - 1]?.end ?? 0;
    const start = word.start ?? previousEnd;

    const nextTimedWord = words.slice(i + 1).find((w) => w.start != null);
    const nextStart = nextTimedWord?.start ?? start + 0.3;
    const end = word.end ?? Math.max(start + 0.05, nextStart);

    out.push({ text: word.text, start, end: Math.max(end, start + 0.05) });
  }
  return out;
}
