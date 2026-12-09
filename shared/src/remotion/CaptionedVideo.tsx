import React from "react";
import { AbsoluteFill, OffthreadVideo, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import type { CaptionDoc, Line, Position, Word } from "../types";
import { DEFAULT_LOOK, DIM_OPACITY, type CaptionLook, type TextLook, type Upcoming } from "../look";
import { lineAppears, lineOnScreen } from "../lines";
import { lineMotion } from "./animations";
import { EMOTION_LOOKS, type EmotionLook } from "./emotionLook";
import { FONT_FAMILY } from "./fonts";
import { soloWordAt, stretchedText } from "./performance";

export interface CaptionedVideoProps {
  doc: CaptionDoc;
  [key: string]: unknown; // Remotion requires props to be a plain record
}

/** A word counts as emphasised (and gets the accent styling) above this score. */
export const EMPHASIS_THRESHOLD = 0.55;

/** The creator's emphasis choice if they made one, otherwise what the audio says. */
export function isEmphasised(word: Word): boolean {
  return word.style.emphasis?.value ?? (word.prosody?.emphasis ?? 0) >= EMPHASIS_THRESHOLD;
}

const PLACEMENT: Record<Position, React.CSSProperties> = {
  top: { justifyContent: "flex-start", paddingTop: "14%" },
  middle: { justifyContent: "center" },
  bottom: { justifyContent: "flex-end", paddingBottom: "24%" }, // stays above the Reels/Shorts UI
};

export const CaptionedVideo: React.FC<CaptionedVideoProps> = ({ doc }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = frame / fps;

  return (
    <AbsoluteFill style={{ backgroundColor: "black" }}>
      {doc.video.src ? (
        <OffthreadVideo src={doc.video.src} style={{ width: "100%", height: "100%" }} />
      ) : null}
      <Captions doc={doc} t={t} frame={frame} fps={fps} />
    </AbsoluteFill>
  );
};

interface CaptionsProps {
  doc: CaptionDoc;
  t: number;
  frame: number;
  fps: number;
}

const Captions: React.FC<CaptionsProps> = ({ doc, t, frame, fps }) => {
  const { width } = useVideoConfig();
  // Nothing is drawn during a silent gap (see lineOnScreen in lines.ts).
  const line = lineOnScreen(doc.lines, t);
  if (!line) return null;

  const captionLook = doc.style.look ?? DEFAULT_LOOK;
  const fontSize = Math.round(width * doc.style.size * captionLook.normal.size);
  const appearedAt = Math.round(lineAppears(line) * fps);
  const emotion = line.emotion?.value ?? "neutral";
  const emotionLook = EMOTION_LOOKS[emotion];
  // The shake setting scales the entrance: 0 = the line just fades in, 2 = twice the motion.
  const entrance = lineMotion(emotion, frame - appearedAt, fps, fontSize);
  const motion = { opacity: entrance.opacity, ...scaleMotion(entrance, captionLook.shake) };
  const wordProps = { t, fps, emotionLook, captionLook, accent: doc.style.accent, fontSize };
  // A line can sit somewhere other than the rest ("is line ko upar karo").
  const placement = PLACEMENT[line.position?.value ?? doc.style.position.value];

  // A solo word replaces the line while it's said ("asli ko akela bada dikhao").
  const solo = soloWordAt(line, t);
  if (solo) {
    return (
      <AbsoluteFill style={{ alignItems: "center", ...placement }}>
        <SoloWord word={solo} {...wordProps} />
      </AbsoluteFill>
    );
  }

  const transform = [
    `translate(${motion.translateX}px, ${motion.translateY}px)`,
    `scale(${motion.scale})`,
    `rotate(${motion.rotate}deg)`,
  ].join(" ");

  return (
    <AbsoluteFill style={{ alignItems: "center", ...placement }}>
      {/* Words wrap like text, with a fixed gap, so a word's highlight or motion never shifts
          its neighbours. */}
      <div
        style={{
          maxWidth: "88%",
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "center",
          alignItems: "center",
          columnGap: "0.32em",
          rowGap: "0.08em",
          fontFamily: FONT_FAMILY[captionLook.normal.font],
          fontSize,
          lineHeight: 1.2,
          textTransform: emotionLook.uppercase ? "uppercase" : undefined,
          fontStyle: emotionLook.italic ? "italic" : undefined,
          opacity: motion.opacity,
          transform,
        }}
      >
        {line.words.map((w) => (
          <CaptionWord key={w.id} word={w} {...wordProps} />
        ))}
      </div>
    </AbsoluteFill>
  );
};

interface CaptionWordProps {
  word: Word;
  t: number;
  fps: number;
  /** The line's emotion: highlight, motion, outline, glow. */
  emotionLook: EmotionLook;
  /** The caption look: fonts, sizes and colours for normal and stressed words, upcoming, shake, stretch. */
  captionLook: CaptionLook;
  accent: string;
  fontSize: number;
}

const CaptionWord: React.FC<CaptionWordProps> = ({ word, t, fps, emotionLook, captionLook, accent, fontSize }) => {
  const emphasised = isEmphasised(word);
  const wordLook = emphasised ? captionLook.stressed : captionLook.normal;
  const elongated = word.prosody?.elongated ?? false;
  const spoken = t >= word.start;
  const active = spoken && t < word.end;

  // A colour set on the word skips the highlight, so that colour stays readable.
  const onHighlight = active && emotionLook.highlight && !word.style.color?.value;
  const color = wordColor({ word, emphasised, active, onHighlight, emotionLook, captionLook, accent });
  const weight = wordWeight(word, captionLook, wordLook);
  // Sizes are relative to the line's font size, which already includes the normal-word size.
  const size = word.style.scale?.value ?? (emphasised ? captionLook.stressed.size : 1);

  // The word being said moves the emotion's way (× shake); elongated words stretch sideways
  // while said (× stretch).
  const move = active
    ? scaleMotion(emotionLook.activeWord(Math.round((t - word.start) * fps), fps), captionLook.shake)
    : NO_MOTION;
  const stretch = elongated
    ? interpolate(t, [word.start, word.end], [1, 1 + 0.1 * captionLook.stretch], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      })
    : 1;
  const transform = [
    `translate(${move.translateX}em, ${move.translateY}em)`,
    `scale(${move.scale * stretch}, ${move.scale})`,
    `rotate(${move.rotate}deg)`,
  ].join(" ");

  const px = fontSize * size;
  const shadows = [`0 ${px * 0.05}px ${px * 0.12}px rgba(0,0,0,0.55)`];
  if (emotionLook.glow > 0) shadows.push(`0 0 ${px * emotionLook.glow}px ${emotionLook.color}`);

  return (
    <span
      style={{
        display: "inline-block",
        // Every word has the same padding, so the highlight appearing never moves the line.
        padding: "0.02em 0.14em",
        borderRadius: "0.22em",
        backgroundColor: onHighlight ? emotionLook.color : "transparent",
        boxShadow: onHighlight ? `0 ${px * 0.06}px ${px * 0.2}px rgba(0,0,0,0.45)` : undefined,
        fontFamily: FONT_FAMILY[wordLook.font],
        fontSize: `${size}em`,
        color,
        fontWeight: weight,
        letterSpacing: elongated ? "0.04em" : undefined,
        transform,
        transformOrigin: "center 70%",
        // Upcoming words take their space even when hidden, so the line never jumps.
        opacity: spoken ? 1 : UPCOMING_OPACITY[captionLook.upcoming],
        // On the highlight the outline isn't needed; everywhere else it keeps text readable on any
        // background.
        WebkitTextStroke: onHighlight ? undefined : `${Math.max(1.5, px * 0.09)}px ${emotionLook.stroke}`,
        paintOrder: "stroke fill",
        textShadow: onHighlight ? undefined : shadows.join(", "),
      }}
    >
      {word.style.stretch?.value ? stretchedText(word, t, captionLook.stretch) : word.text}
    </span>
  );
};

/** Upcoming words (not said yet): shown, dimmed or hidden. */
const UPCOMING_OPACITY: Record<Upcoming, number> = { show: 1, dim: DIM_OPACITY, hide: 0 };

interface WordColorInputs {
  word: Word;
  emphasised: boolean;
  /** Being said right now. */
  active: boolean;
  /** Being said and sitting on the emotion's highlight. */
  onHighlight: boolean;
  emotionLook: EmotionLook;
  captionLook: CaptionLook;
  accent: string;
}

/**
 * A word's text colour. The first rule that applies wins:
 *   1. a colour the creator set on the word
 *   2. being said, on the highlight: the emotion's colour for text on its highlight
 *   3. a stressed word, said or not: the look's stressed colour, or the accent
 *   4. being said: the emotion's colour
 *   5. any other word: the look's normal colour, or the emotion's text colour
 */
function wordColor(inputs: WordColorInputs): string {
  const { word, emphasised, active, onHighlight, emotionLook, captionLook, accent } = inputs;
  const setOnWord = word.style.color?.value;
  if (setOnWord !== undefined) return setOnWord;
  if (onHighlight) return emotionLook.onColor;
  if (emphasised) return captionLook.stressed.color ?? accent;
  if (active) return emotionLook.color;
  return captionLook.normal.color ?? emotionLook.textColor;
}

/** Weight for a word the creator made bold. */
const BOLD_WEIGHT = 900;

/**
 * A word's font weight:
 *   bold on   → BOLD_WEIGHT
 *   bold off  → the normal-word weight, even for a stressed word
 *   not set   → the weight for this kind of word (normal or stressed)
 */
function wordWeight(word: Word, captionLook: CaptionLook, wordLook: TextLook): number {
  const bold = word.style.bold?.value;
  if (bold === true) return BOLD_WEIGHT;
  if (bold === false) return captionLook.normal.weight;
  return wordLook.weight;
}

// ---------- A word on its own ----------

/** How much bigger a solo word is than the line's text. */
const SOLO_SIZE = 2.6;

/** A word shown alone, big, punching in as it's said. Uses the emotion's case and glow. */
const SoloWord: React.FC<CaptionWordProps> = ({ word, t, fps, emotionLook, captionLook, accent, fontSize }) => {
  const { width } = useVideoConfig();
  const text = word.style.stretch?.value ? stretchedText(word, t, captionLook.stretch) : word.text;

  // As big as asked, but never wider than the frame (Poppins Black caps are about 0.7em per letter).
  const wanted = fontSize * SOLO_SIZE * (word.style.scale?.value ?? 1);
  const fits = (width * 0.88) / (Math.max(3, text.length) * 0.7);
  const size = Math.min(wanted, fits);

  const sinceStart = Math.max(0, Math.round((t - word.start) * fps));
  const punch = spring({ frame: sinceStart, fps, config: { damping: 11, stiffness: 240 } });
  const color = word.style.color?.value ?? captionLook.stressed.color ?? accent;
  const glow = emotionLook.glow > 0 ? `, 0 0 ${size * 0.35}px ${emotionLook.color}` : "";

  return (
    <span
      style={{
        fontFamily: FONT_FAMILY[captionLook.stressed.font],
        fontSize: size,
        fontWeight: captionLook.stressed.weight,
        lineHeight: 1.1,
        color,
        textTransform: emotionLook.uppercase ? "uppercase" : undefined,
        fontStyle: emotionLook.italic ? "italic" : undefined,
        transform: `scale(${1.35 - 0.35 * punch})`,
        opacity: interpolate(punch, [0, 0.4], [0.4, 1], { extrapolateRight: "clamp" }),
        WebkitTextStroke: `${Math.max(2, size * 0.08)}px ${emotionLook.stroke}`,
        paintOrder: "stroke fill",
        textShadow: `0 ${size * 0.05}px ${size * 0.14}px rgba(0,0,0,0.6)${glow}`,
      }}
    >
      {text}
    </span>
  );
};

const NO_MOTION = { scale: 1, translateY: 0, translateX: 0, rotate: 0 };

/** The emotion's word motion, stronger or weaker: 0 = still, 1 = as designed, 2 = double. */
function scaleMotion(move: typeof NO_MOTION, amount: number): typeof NO_MOTION {
  return {
    scale: 1 + (move.scale - 1) * amount,
    translateX: move.translateX * amount,
    translateY: move.translateY * amount,
    rotate: move.rotate * amount,
  };
}
