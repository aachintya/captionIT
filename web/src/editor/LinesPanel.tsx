// The transcript, one row per caption line: search it, see when each caption starts and ends,
// jump to a line, pick a word to edit it, or override a line's emotion.
import { useState, type CSSProperties } from "react";
import { isEmphasised } from "@captionit/shared/composition";
import {
  EMOTIONS,
  lineEnd,
  lineStart,
  type CaptionDoc,
  type Emotion,
  type Line,
  type Op,
  type ThisLine,
  type Word,
} from "@captionit/shared";
import { formatTime } from "./time";

interface LinesPanelProps {
  doc: CaptionDoc;
  /** The line "is line" refers to; highlighted, and dimmer when it's only the last one shown. */
  thisLine?: ThisLine;
  /** The word being edited on its own, if any. */
  selectedWordId?: string;
  onSeek: (seconds: number) => void;
  onSelectWord: (word: Word) => void;
  onOps: (ops: Op[]) => void;
}

export function LinesPanel({ doc, thisLine, selectedWordId, onSeek, onSelectWord, onOps }: LinesPanelProps) {
  const [query, setQuery] = useState("");
  if (!doc.lines.length) return null;

  const search = normalize(query);
  const matches = (word: Word) => search !== "" && normalize(word.text).includes(search);
  const shownLines = search ? doc.lines.filter((line) => line.words.some(matches)) : doc.lines;
  const matchCount = shownLines.reduce((n, line) => n + line.words.filter(matches).length, 0);

  function highlightFor(line: Line): LineHighlight {
    if (line.id !== thisLine?.line.id) return "none";
    return thisLine.onScreen ? "on-screen" : "last-shown";
  }

  return (
    <div className="panel lines">
      <h2>
        Transcript <small>click a caption to jump · click a word to edit just that word</small>
      </h2>

      <div className="search">
        <input
          type="search"
          value={query}
          placeholder="Find a word…"
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") setQuery("");
            // Enter picks the first match, so "type, Enter" lands on the word.
            if (e.key === "Enter") {
              const first = shownLines.flatMap((line) => line.words).find(matches);
              if (first) onSelectWord(first);
            }
          }}
        />
        {search && (
          <small>
            {matchCount === 0 ? "No matches" : `${matchCount} ${matchCount === 1 ? "match" : "matches"} in ${shownLines.length} ${shownLines.length === 1 ? "caption" : "captions"}`}
          </small>
        )}
      </div>

      <ul>
        {shownLines.map((line) => (
          <LineRow
            key={line.id}
            number={doc.lines.indexOf(line) + 1}
            line={line}
            highlight={highlightFor(line)}
            selectedWordId={selectedWordId}
            isMatch={matches}
            onSeek={onSeek}
            onSelectWord={onSelectWord}
            onOps={onOps}
          />
        ))}
      </ul>
    </div>
  );
}

/** Case- and accent-insensitive, so "khana" finds "Khāna". */
function normalize(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .trim();
}

// ---------- One line ----------

type LineHighlight = "none" | "on-screen" | "last-shown";

interface LineRowProps {
  number: number;
  line: Line;
  highlight: LineHighlight;
  selectedWordId?: string;
  isMatch: (word: Word) => boolean;
  onSeek: (seconds: number) => void;
  onSelectWord: (word: Word) => void;
  onOps: (ops: Op[]) => void;
}

function LineRow({ number, line, highlight, selectedWordId, isMatch, onSeek, onSelectWord, onOps }: LineRowProps) {
  const start = lineStart(line);
  const end = lineEnd(line);

  return (
    <li className={highlight} onClick={() => onSeek(start)}>
      <span className="time" title={`Caption ${number}`}>
        {formatTime(start)}
        <br />
        {formatTime(end)}
      </span>

      <span className="words">
        {line.words.map((word) => (
          <LineWord
            key={word.id}
            word={word}
            selected={word.id === selectedWordId}
            match={isMatch(word)}
            onSelect={() => onSelectWord(word)}
          />
        ))}
      </span>

      <EmotionSelect line={line} onOps={onOps} />
    </li>
  );
}

// ---------- Emotion (also used by the word controls) ----------

export function EmotionSelect({ line, onOps }: { line: Line; onOps: (ops: Op[]) => void }) {
  const emotion = line.emotion?.value ?? "neutral";
  const setByUser = line.emotion?.by === "user";

  function setEmotion(emotion: Emotion) {
    onOps([{ op: "setLineEmotion", lineIds: [line.id], emotion, by: "user" }]);
  }

  return (
    <select
      value={emotion}
      className={setByUser ? "user" : ""}
      title={setByUser ? "Set by you" : "Picked by AI"}
      onClick={(e) => e.stopPropagation()} // don't also seek
      onChange={(e) => setEmotion(e.target.value as Emotion)}
    >
      {EMOTIONS.map((option) => (
        <option key={option} value={option}>
          {option}
        </option>
      ))}
    </select>
  );
}

// ---------- One word ----------

interface LineWordProps {
  word: Word;
  selected: boolean;
  match: boolean;
  onSelect: () => void;
}

/** Underlined = emphasised, italic = stretched, boxed = shown on its own; colour/bold show the word's style. */
function LineWord({ word, selected, match, onSelect }: LineWordProps) {
  const { prosody, style } = word;

  const classes = ["w"];
  if (isEmphasised(word)) classes.push("emph");
  if (prosody?.elongated || style.stretch?.value) classes.push("long");
  if (style.solo?.value) classes.push("solo");
  if (match) classes.push("match");
  if (selected) classes.push("selected");

  const wordStyle: CSSProperties = {
    color: style.color?.value,
    fontWeight: style.bold?.value ? 800 : undefined,
  };

  return (
    <button
      type="button"
      className={classes.join(" ")}
      style={wordStyle}
      title={`${formatTime(word.start)} – ${formatTime(word.end)} · click to edit this word`}
      onClick={(e) => {
        e.stopPropagation(); // the word's own seek, not the line's
        onSelect();
      }}
    >
      {word.text}
    </button>
  );
}
