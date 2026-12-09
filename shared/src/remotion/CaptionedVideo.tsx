import React from "react";
import { AbsoluteFill, OffthreadVideo, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import type { CaptionDoc, Line, Position, Word } from "../types";
import { DEFAULT_LOOK, DIM_OPACITY, type CaptionLook } from "../look";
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

  const caption = doc.style.look ?? DEFAULT_LOOK;
  const fontSize = Math.round(width * doc.style.size * caption.normal.size);
  const appearedAt = Math.round(lineAppears(line) * fps);
  const emotion = line.emotion?.value ?? "neutral";
  const look = EMOTION_LOOKS[emotion];
  // The shake setting scales the entrance: 0 = the line just fades in, 2 = twice the motion.
  const entrance = lineMotion(emotion, frame - appearedAt, fps, fontSize);
  const motion = {
    opacity: entrance.opacity,
    translateX: entrance.translateX * caption.shake,
    translateY: entrance.translateY * caption.shake,
    scale: 1 + (entrance.scale - 1) * caption.shake,
    rotate: entrance.rotate * caption.shake,
  };
  const wordProps = { t, fps, look, caption, accent: doc.style.accent, fontSize };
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
          fontFamily: FONT_FAMILY[caption.normal.font],
          fontSize,
          lineHeight: 1.2,
          textTransform: look.uppercase ? "uppercase" : undefined,
          fontStyle: look.italic ? "italic" : undefined,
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
  look: EmotionLook;
  caption: CaptionLook;
  accent: string;
  fontSize: number;
}

const CaptionWord: React.FC<CaptionWordProps> = ({ word, t, fps, look, caption, accent, fontSize }) => {
  const emphasised = isEmphasised(word);
  const text = emphasised ? caption.stressed : caption.normal;
  const elongated = word.prosody?.elongated ?? false;
  const spoken = t >= word.start;
  const active = spoken && t < word.end;

  // A colour set on the word wins; the highlight is skipped so that colour stays readable.
  // Then the look's colour for this kind of word, then the emotion's.
  const chosenColor = word.style.color?.value;
  const onHighlight = active && look.highlight && !chosenColor;
  const restColor = emphasised ? (caption.stressed.color ?? accent) : (caption.normal.color ?? look.textColor);
  const color = chosenColor ?? (onHighlight ? look.onColor : active ? look.color : restColor);
  const weight = word.style.bold?.value === true ? 900 : word.style.bold?.value === false ? caption.normal.weight : text.weight;
  // Sizes are relative to the line's font size, which already includes the normal-word size.
  const size = word.style.scale?.value ?? (emphasised ? caption.stressed.size : 1);

  // The word being said moves the emotion's way (× shake); elongated words stretch sideways
  // while said (× stretch).
  const move = active
    ? scaleMotion(look.activeWord(Math.round((t - word.start) * fps), fps), caption.shake)
    : NO_MOTION;
  const stretch = elongated
    ? interpolate(t, [word.start, word.end], [1, 1 + 0.1 * caption.stretch], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      })
    : 1;
  // Upcoming words: shown, dimmed, or hidden (still taking their space, so the line never jumps).
  const upcomingOpacity = caption.upcoming === "show" ? 1 : caption.upcoming === "dim" ? DIM_OPACITY : 0;

  const px = fontSize * size;
  const shadows = [`0 ${px * 0.05}px ${px * 0.12}px rgba(0,0,0,0.55)`];
  if (look.glow > 0) shadows.push(`0 0 ${px * look.glow}px ${look.color}`);

  return (
    <span
      style={{
        display: "inline-block",
        // Every word has the same padding, so the highlight appearing never moves the line.
        padding: "0.02em 0.14em",
        borderRadius: "0.22em",
        backgroundColor: onHighlight ? look.color : "transparent",
        boxShadow: onHighlight ? `0 ${px * 0.06}px ${px * 0.2}px rgba(0,0,0,0.45)` : undefined,
        fontFamily: FONT_FAMILY[text.font],
        fontSize: `${size}em`,
        color,
        fontWeight: weight,
        letterSpacing: elongated ? "0.04em" : undefined,
        transform: [
          `translate(${move.translateX}em, ${move.translateY}em)`,
          `scale(${move.scale * stretch}, ${move.scale})`,
          `rotate(${move.rotate}deg)`,
        ].join(" "),
        transformOrigin: "center 70%",
        opacity: spoken ? 1 : upcomingOpacity,
        // On the highlight the outline isn't needed; everywhere else it keeps text readable on any
        // background.
        WebkitTextStroke: onHighlight ? undefined : `${Math.max(1.5, px * 0.09)}px ${look.stroke}`,
        paintOrder: "stroke fill",
        textShadow: onHighlight ? undefined : shadows.join(", "),
      }}
    >
      {word.style.stretch?.value ? stretchedText(word, t, caption.stretch) : word.text}
    </span>
  );
};

// ---------- A word on its own ----------

/** How much bigger a solo word is than the line's text. */
const SOLO_SIZE = 2.6;

/** A word shown alone, big, punching in as it's said. Uses the emotion's case and glow. */
const SoloWord: React.FC<CaptionWordProps> = ({ word, t, fps, look, caption, accent, fontSize }) => {
  const { width } = useVideoConfig();
  const text = word.style.stretch?.value ? stretchedText(word, t, caption.stretch) : word.text;

  // As big as asked, but never wider than the frame (Poppins Black caps are about 0.7em per letter).
  const wanted = fontSize * SOLO_SIZE * (word.style.scale?.value ?? 1);
  const fits = (width * 0.88) / (Math.max(3, text.length) * 0.7);
  const size = Math.min(wanted, fits);

  const sinceStart = Math.max(0, Math.round((t - word.start) * fps));
  const punch = spring({ frame: sinceStart, fps, config: { damping: 11, stiffness: 240 } });
  const color = word.style.color?.value ?? caption.stressed.color ?? accent;
  const glow = look.glow > 0 ? `, 0 0 ${size * 0.35}px ${look.color}` : "";

  return (
    <span
      style={{
        fontFamily: FONT_FAMILY[caption.stressed.font],
        fontSize: size,
        fontWeight: caption.stressed.weight,
        lineHeight: 1.1,
        color,
        textTransform: look.uppercase ? "uppercase" : undefined,
        fontStyle: look.italic ? "italic" : undefined,
        transform: `scale(${1.35 - 0.35 * punch})`,
        opacity: interpolate(punch, [0, 0.4], [0.4, 1], { extrapolateRight: "clamp" }),
        WebkitTextStroke: `${Math.max(2, size * 0.08)}px ${look.stroke}`,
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
