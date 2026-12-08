import type { Line, Word } from "./types";

export interface RawWord {
  text: string;
  start: number;
  end: number;
}

const MAX_WORDS = 6;
const MAX_SECONDS = 2.8;
const PAUSE_BREAK = 0.55; // a pause this long always starts a new line

const ENDS_PHRASE = /[.?!।,;:]$/; // any punctuation that can end a phrase
const ENDS_SENTENCE = /[.?!।]$/; // a full stop: never join across it

interface Token extends RawWord {
  raw: string; // with punctuation, as Sarvam returned it
}

type Phrase = Token[];

/**
 * Splits transcript words into caption lines and gives every word and line a stable id.
 *  1. Cut into phrases at punctuation (. ? ! , ।) and long pauses.
 *  2. Join short neighbouring phrases at commas ("Bhai log," + "aaj ka deal sun") when they fit.
 *  3. Split phrases that are too long into equal parts, so no word is left alone on a line.
 */
export function buildLines(raw: RawWord[]): Line[] {
  const tokens = toTokens(raw);
  const phrases = cutIntoPhrases(tokens);
  const joined = joinAtCommas(phrases);
  const groups = joined.flatMap(splitEvenly);
  return numberLines(groups);
}

function toTokens(raw: RawWord[]): Token[] {
  return raw
    .map((word) => ({ ...word, raw: word.text.trim(), text: stripPunctuation(word.text.trim()) }))
    .filter((token) => token.text !== "");
}

// 1.
function cutIntoPhrases(tokens: Token[]): Phrase[] {
  const phrases: Phrase[] = [];
  let current: Phrase = [];

  tokens.forEach((token, i) => {
    current.push(token);
    const next = tokens[i + 1];
    const isLast = !next;
    const longPause = next && next.start - token.end > PAUSE_BREAK;

    if (isLast || ENDS_PHRASE.test(token.raw) || longPause) {
      phrases.push(current);
      current = [];
    }
  });
  return phrases;
}

// 2.
function joinAtCommas(phrases: Phrase[]): Phrase[] {
  const joined: Phrase[] = [];

  for (const phrase of phrases) {
    const previous = joined[joined.length - 1];
    if (previous && canJoin(previous, phrase)) {
      previous.push(...phrase);
    } else {
      joined.push([...phrase]);
    }
  }
  return joined;
}

/** True if `next` can go on the same line as `previous`: it fits, and only a comma or short pause separates them. */
function canJoin(previous: Phrase, next: Phrase): boolean {
  const lastWord = previous[previous.length - 1];

  const fitsWords = previous.length + next.length <= MAX_WORDS;
  const fitsTime = phraseEnd(next) - previous[0].start <= MAX_SECONDS;
  const softBreak = !ENDS_SENTENCE.test(lastWord.raw) && next[0].start - lastWord.end <= PAUSE_BREAK;

  return fitsWords && fitsTime && softBreak;
}

// 3.
function splitEvenly(phrase: Phrase): Phrase[] {
  const duration = phraseEnd(phrase) - phrase[0].start;
  const partsForWords = Math.ceil(phrase.length / MAX_WORDS);
  const partsForTime = Math.ceil(duration / MAX_SECONDS);
  const parts = Math.max(partsForWords, partsForTime, 1);
  const size = Math.ceil(phrase.length / parts);

  const pieces: Phrase[] = [];
  for (let i = 0; i < phrase.length; i += size) {
    pieces.push(phrase.slice(i, i + size));
  }
  return pieces;
}

/** Lines get ids l0, l1, ... and words w0, w1, ... across the whole video. */
function numberLines(groups: Phrase[]): Line[] {
  let wordIndex = 0;
  return groups.map((group, lineIndex) => ({
    id: `l${lineIndex}`,
    words: group.map((token): Word => ({
      id: `w${wordIndex++}`,
      text: token.text,
      start: token.start,
      end: token.end,
      style: {},
    })),
  }));
}

function phraseEnd(phrase: Phrase): number {
  return phrase[phrase.length - 1].end;
}

function stripPunctuation(text: string): string {
  return text.replace(/^[\s"'“”‘’(]+|[\s"'“”‘’),.?!।:;]+$/g, "");
}

export function lineStart(line: Line): number {
  return line.words[0].start;
}

export function lineEnd(line: Line): number {
  return line.words[line.words.length - 1].end;
}

// ---------- Which line is on screen, and what "this line" means ----------
// The renderer, the editor preview and the edit commands all use these, so they always agree.

/** A line appears this long before its first word... */
export const LEAD_IN = 0.05;
/** ...and stays up this long after its last word, unless the next line starts first. */
export const HOLD_AFTER_LINE = 0.6;

/** The time the line appears on screen (just before its first word). */
export function lineAppears(line: Line): number {
  return lineStart(line) - LEAD_IN;
}

/** The line on screen at `t` seconds, or undefined during a silent gap. */
export function lineOnScreen(lines: Line[], t: number): Line | undefined {
  return lines.find((line, i) => {
    const next = lines[i + 1];
    const nextAppears = next ? lineAppears(next) : Infinity;
    const disappears = Math.min(lineEnd(line) + HOLD_AFTER_LINE, nextAppears);
    return t >= lineAppears(line) && t < disappears;
  });
}

export interface ThisLine {
  line: Line;
  /** false when the video is in a silent gap and `line` is the last one shown. */
  onScreen: boolean;
}

/**
 * What "this line" / "is line" means in a command at `t` seconds:
 *  - the line on screen, if there is one;
 *  - in a silent gap, the last line that was shown (the creator has just seen it);
 *  - before the first line, nothing: the agent asks which line.
 */
export function thisLine(lines: Line[], t: number): ThisLine | undefined {
  const visible = lineOnScreen(lines, t);
  if (visible) return { line: visible, onScreen: true };

  const alreadyShown = lines.filter((line) => lineAppears(line) <= t);
  const lastShown = alreadyShown[alreadyShown.length - 1];
  return lastShown ? { line: lastShown, onScreen: false } : undefined;
}
