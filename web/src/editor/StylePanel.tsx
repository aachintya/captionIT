// Style controls, with the scope always in view: either every caption (preset, fonts, sizes,
// upcoming words, shake, stretch: see LookControls) or the one word picked in the transcript (emphasis, on its own, spelling, its
// caption's emotion). No AI involved: each control is one op.
import { useEffect, useState } from "react";
import { isEmphasised } from "@captionit/shared/composition";
import type { CaptionDoc, Line, Op, StyleChange, Word } from "@captionit/shared";
import { EmotionSelect } from "./LinesPanel";
import { LookControls } from "./LookControls";
import { formatTime } from "./time";

interface StylePanelProps {
  doc: CaptionDoc;
  /** The word being edited on its own; unset = editing all captions. */
  selected?: { word: Word; line: Line };
  /** A word was picked earlier, so the "This word" tab can go back to it. */
  canPickWord: boolean;
  pickedText?: string;
  onSelectAll: () => void;
  onSelectWord: () => void;
  onOps: (ops: Op[]) => void;
}

export function StylePanel({ doc, selected, canPickWord, pickedText, onSelectAll, onSelectWord, onOps }: StylePanelProps) {
  const scope = selected ? "word" : "all";

  return (
    <div className={`panel style scope-${scope}`}>
      <div className="scope" role="tablist" aria-label="What you're editing">
        <span>Editing</span>
        <div className="seg">
          <button role="tab" aria-selected={scope === "all"} className={scope === "all" ? "active" : ""} onClick={onSelectAll}>
            All captions
          </button>
          <button
            role="tab"
            aria-selected={scope === "word"}
            className={scope === "word" ? "active" : ""}
            disabled={!canPickWord}
            title={canPickWord ? undefined : "Click a word in the transcript first"}
            onClick={onSelectWord}
          >
            {pickedText ? <>This word: “{pickedText}”</> : "One word"}
          </button>
        </div>
      </div>

      {selected ? (
        <WordControls key={selected.word.id} doc={doc} word={selected.word} line={selected.line} onOps={onOps} />
      ) : (
        <LookControls doc={doc} onOps={onOps} />
      )}
    </div>
  );
}

// ---------- One word ----------

type EmphasisChoice = "auto" | "on" | "off";

interface WordControlsProps {
  doc: CaptionDoc;
  word: Word;
  line: Line;
  onOps: (ops: Op[]) => void;
}

function WordControls({ doc, word, line, onOps }: WordControlsProps) {
  const lineNumber = doc.lines.indexOf(line) + 1;
  const emphasis: EmphasisChoice =
    word.style.emphasis === undefined ? "auto" : word.style.emphasis.value ? "on" : "off";
  const solo = word.style.solo?.value ?? false;
  const hasStyle = Object.keys(word.style).length > 0;

  function setStyle(style: StyleChange) {
    onOps([{ op: "setWordStyle", wordIds: [word.id], style, by: "user" }]);
  }

  function setEmphasis(choice: EmphasisChoice) {
    setStyle({ emphasis: choice === "auto" ? null : choice === "on" });
  }

  // Spelling: edited in place, saved on Enter or when the field loses focus.
  const [text, setText] = useState(word.text);
  useEffect(() => setText(word.text), [word.text]);
  function saveText() {
    const fixed = text.trim();
    if (fixed && fixed !== word.text) onOps([{ op: "setWordText", wordId: word.id, text: fixed, by: "user" }]);
    else setText(word.text);
  }

  const heard = isEmphasisedByAudio(word) ? "stressed in the audio" : "not stressed in the audio";

  return (
    <>
      <p className="scope-note">
        Only “{word.text}” changes: caption {lineNumber}, {formatTime(word.start)} – {formatTime(word.end)}.
      </p>

      <div className="controls">
        <span>Spelling</span>
        <input
          className="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={saveText}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape") setText(word.text);
          }}
        />

        <span>Emphasis</span>
        <div className="seg" title={`Auto follows the audio: this word was ${heard}`}>
          {(["auto", "on", "off"] as const).map((choice) => (
            <button key={choice} className={emphasis === choice ? "active" : ""} onClick={() => setEmphasis(choice)}>
              {choice === "auto" ? `Auto (${isEmphasisedByAudio(word) ? "on" : "off"})` : choice}
            </button>
          ))}
        </div>

        <span>On its own</span>
        <label className="toggle">
          <input type="checkbox" checked={solo} onChange={(e) => setStyle({ solo: e.target.checked ? true : null })} />
          Show this word alone, big, while it's said
        </label>

        <span>Emotion</span>
        <span className="row">
          <EmotionSelect line={line} onOps={onOps} />
          <small>applies to the whole of caption {lineNumber}</small>
        </span>
      </div>

      <button
        className="reset"
        disabled={!hasStyle}
        onClick={() => setStyle({ emphasis: null, color: null, bold: null, scale: null, solo: null, stretch: null })}
      >
        Reset this word's style
      </button>
    </>
  );
}

/** What the emphasis would be with no override: the audio's call. */
function isEmphasisedByAudio(word: Word): boolean {
  return isEmphasised({ ...word, style: { ...word.style, emphasis: undefined } });
}
