// Controls that change every caption: preset, position, normal and stressed word type,
// upcoming words, shake and stretch. Each control sends one op; the preview updates at once
// (see useProject) and the look is saved with the project.
import { FONT_FAMILY } from "@captionit/shared/fonts";
import {
  DEFAULT_LOOK,
  FONT_WEIGHTS,
  FONTS,
  LIMITS,
  POSITIONS,
  PRESETS,
  UPCOMING,
  matchingPreset,
  type CaptionDoc,
  type FontName,
  type LookChange,
  type Op,
  type Position,
  type Preset,
  type TextLook,
} from "@captionit/shared";

interface LookControlsProps {
  doc: CaptionDoc;
  onOps: (ops: Op[]) => void;
}

const UPCOMING_LABELS = { show: "Show", dim: "Dim", hide: "Hide" } as const;

export function LookControls({ doc, onOps }: LookControlsProps) {
  const look = doc.style.look ?? DEFAULT_LOOK;
  const accent = doc.style.accent;
  const preset = matchingPreset(look, accent);

  function change(change: LookChange) {
    onOps([{ op: "setLook", look: change }]);
  }

  function applyPreset(preset: Preset) {
    onOps([
      { op: "setLook", look: preset.look },
      { op: "setAccent", color: preset.accent, by: "user" },
    ]);
  }

  function setPosition(position: Position) {
    onOps([{ op: "setPosition", position, by: "user" }]);
  }

  function setAccent(color: string) {
    onOps([{ op: "setAccent", color: color.toUpperCase(), by: "user" }]);
  }

  return (
    <>
      <p className="scope-note">Changes here apply to every caption. Click a word in the transcript to edit just that word.</p>

      <div className="presets" role="radiogroup" aria-label="Preset">
        {PRESETS.map((p) => (
          <button
            key={p.id}
            role="radio"
            aria-checked={preset?.id === p.id}
            className={preset?.id === p.id ? "preset active" : "preset"}
            title={p.description}
            onClick={() => applyPreset(p)}
          >
            <span className="sample">
              <span style={{ fontFamily: FONT_FAMILY[p.look.normal.font], fontWeight: p.look.normal.weight }}>Aaj </span>
              <span style={{ fontFamily: FONT_FAMILY[p.look.stressed.font], fontWeight: p.look.stressed.weight, color: p.accent }}>
                FREE
              </span>
            </span>
            <b>{p.name}</b>
            <small>{p.description}</small>
          </button>
        ))}
      </div>
      <p className="scope-note">{preset ? `Preset: ${preset.name}` : "Custom look (changed from a preset)"}</p>

      <div className="controls">
        <span>Position</span>
        <div className="seg">
          {POSITIONS.map((position) => (
            <button
              key={position}
              className={doc.style.position.value === position ? "active" : ""}
              onClick={() => setPosition(position)}
            >
              {position}
            </button>
          ))}
        </div>
      </div>

      <TextControls
        title="Normal words"
        text={look.normal}
        sizeRange={LIMITS.normalSize}
        sizeHint="of the base size"
        autoColorLabel="Emotion"
        onChange={(normal) => change({ normal })}
      />

      <TextControls
        title="Stressed words"
        text={look.stressed}
        sizeRange={LIMITS.stressedSize}
        sizeHint="of normal words"
        // Stressed words use the highlight colour (style.accent), which the AI can also set.
        colorValue={accent}
        onColor={setAccent}
        onChange={(stressed) => change({ stressed })}
      />

      <fieldset>
        <legend>Motion and timing</legend>
        <div className="controls">
          <span>Upcoming words</span>
          <div className="seg">
            {UPCOMING.map((u) => (
              <button key={u} className={look.upcoming === u ? "active" : ""} onClick={() => change({ upcoming: u })}>
                {UPCOMING_LABELS[u]}
              </button>
            ))}
          </div>

          <span>Shake</span>
          <Slider value={look.shake} range={LIMITS.shake} onChange={(shake) => change({ shake })} format={times} />

          <span>Stretch</span>
          <Slider value={look.stretch} range={LIMITS.stretch} onChange={(stretch) => change({ stretch })} format={times} />
        </div>
      </fieldset>
    </>
  );
}

// ---------- Font, weight, colour, size for one kind of word ----------

interface TextControlsProps {
  title: string;
  text: TextLook;
  sizeRange: readonly [number, number];
  sizeHint: string;
  /** Normal words: the label for "no colour of my own". */
  autoColorLabel?: string;
  /** Stressed words: the colour is the highlight colour, not text.color. */
  colorValue?: string;
  onColor?: (color: string) => void;
  onChange: (change: Partial<TextLook>) => void;
}

function TextControls({ title, text, sizeRange, sizeHint, autoColorLabel, colorValue, onColor, onChange }: TextControlsProps) {
  const weights: readonly number[] = FONT_WEIGHTS[text.font];

  function setFont(font: FontName) {
    // Keep the weight if the new font has it; otherwise its closest weight (the patch picks it).
    onChange({ font });
  }

  const color = colorValue ?? text.color ?? "#FFFFFF";
  const isAuto = !colorValue && text.color === null;

  return (
    <fieldset>
      <legend>{title}</legend>
      <div className="controls">
        <span>Font</span>
        <select value={text.font} onChange={(e) => setFont(e.target.value as FontName)}>
          {FONTS.map((font) => (
            <option key={font} value={font} style={{ fontFamily: FONT_FAMILY[font] }}>
              {font}
            </option>
          ))}
        </select>

        <span>Weight</span>
        <div className="seg">
          {weights.map((w) => (
            <button key={w} className={text.weight === w ? "active" : ""} disabled={weights.length === 1} onClick={() => onChange({ weight: w })}>
              {w}
            </button>
          ))}
        </div>

        <span>Colour</span>
        <span className="row">
          <input
            type="color"
            value={color}
            className={isAuto ? "auto" : ""}
            onChange={(e) => (onColor ? onColor(e.target.value) : onChange({ color: e.target.value }))}
          />
          {autoColorLabel && (
            <button className={isAuto ? "chip active" : "chip"} onClick={() => onChange({ color: null })} title="Use each line's emotion colour">
              {autoColorLabel}
            </button>
          )}
        </span>

        <span>Size</span>
        <span className="row">
          <Slider value={text.size} range={sizeRange} onChange={(size) => onChange({ size })} format={percent} />
          <small>{sizeHint}</small>
        </span>
      </div>
    </fieldset>
  );
}

// ---------- Slider ----------

interface SliderProps {
  value: number;
  range: readonly [number, number];
  onChange: (value: number) => void;
  format: (value: number) => string;
}

function Slider({ value, range, onChange, format }: SliderProps) {
  return (
    <span className="slider">
      <input type="range" min={range[0]} max={range[1]} step={0.05} value={value} onChange={(e) => onChange(Number(e.target.value))} />
      <output>{format(value)}</output>
    </span>
  );
}

const percent = (v: number) => `${Math.round(v * 100)}%`;
const times = (v: number) => (v === 0 ? "off" : `${v.toFixed(2).replace(/0$/, "")}×`);
