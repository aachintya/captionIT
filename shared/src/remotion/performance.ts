// Timing and text for the two "performance" word styles: a word that lands on its own (solo)
// and a word whose vowel is drawn stretched (stretch). Both follow the word's own timing.
import { interpolate } from "remotion";
import type { Line, Word } from "../types";

const CLAMP = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

/** A solo word appears this much before it's said, like a line does (LEAD_IN in lines.ts). */
const SOLO_LEAD_IN = 0.03;
/** A solo word stays at least this long, so a quick word still lands; then the line comes back. */
const SOLO_MIN_SECONDS = 0.45;

/** The solo word being said at time t, if any. While it's on, it replaces the line on screen. */
export function soloWordAt(line: Line, t: number): Word | undefined {
  return line.words.find((word) => {
    if (!word.style.solo?.value) return false;
    const until = Math.max(word.end, word.start + SOLO_MIN_SECONDS);
    return t >= word.start - SOLO_LEAD_IN && t < until;
  });
}

/** Most extra vowels a stretched word gets at stretch 1: "sirf" → "siiiirf". */
const MAX_EXTRA_VOWELS = 3;
/** A stretched word reaches its full length over at least this long, even if it was said faster. */
const MIN_STRETCH_SECONDS = 0.3;

/**
 * The word as it should read at time t when stretched: it grows while it's said and stays
 * stretched after. The last vowel group is the one creators hold ("bhai" → "bhaaai",
 * "nahi" → "nahiii", "yaar" → "yaaaar"); a word with no vowel is left as it is.
 */
export function stretchedText(word: Word, t: number, amount = 1): string {
  const groups = [...word.text.matchAll(/[aeiou]+/gi)];
  const last = groups[groups.length - 1];
  // amount is the look's stretch setting: 0 = none, 1 = up to 3 extra vowels, 2 = up to 6.
  const most = Math.round(MAX_EXTRA_VOWELS * amount);
  if (!last || t < word.start || most < 1) return word.text;

  const fullAt = Math.max(word.end, word.start + MIN_STRETCH_SECONDS);
  const extra = Math.round(interpolate(t, [word.start, fullAt], [1, most], CLAMP));
  const at = last.index! + 1; // repeat the group's first vowel, right after it
  const vowel = word.text[last.index!];
  return word.text.slice(0, at) + vowel.repeat(extra) + word.text.slice(at);
}
