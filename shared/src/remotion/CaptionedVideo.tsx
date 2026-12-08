import React from "react";
import { AbsoluteFill, OffthreadVideo, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import { loadFont } from "@remotion/google-fonts/Poppins";
import type { CaptionDoc, Line, Position, Word } from "../types";
import { lineAppears, lineOnScreen } from "../lines";
import { lineMotion } from "./animations";
import { EMOTION_LOOKS, type EmotionLook } from "./emotionLook";
import { soloWordAt, stretchedText } from "./performance";

const { fontFamily } = loadFont("normal", { weights: ["600", "800", "900"], subsets: ["latin"] });
loadFont("italic", { weights: ["800"], subsets: ["latin"] }); // sarcastic lines are italic

export interface CaptionedVideoProps {
  doc: CaptionDoc;
  [key: string]: unknown; // Remotion requires props to be a plain record
}

/** A word counts as emphasised (and gets the accent styling) above this score. */
export const EMPHASIS_THRESHOLD = 0.55;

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
      {doc.video.src ? <OffthreadVideo src={doc.video.src} style={{ width: "100%", height: "100%" }} /> : null}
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

  const fontSize = Math.round(width * doc.style.size);
  const appearedAt = Math.round(lineAppears(line) * fps);
  const emotion = line.emotion?.value ?? "neutral";
  const look = EMOTION_LOOKS[emotion];
  const motion = lineMotion(emotion, frame - appearedAt, fps, fontSize);
  // A line can sit somewhere other than the rest ("is line ko upar karo").
  const placement = PLACEMENT[line.position?.value ?? doc.style.position.value];

  // A solo word replaces the line while it's said ("asli ko akela bada dikhao").
  const solo = soloWordAt(line, t);
  if (solo) {
    return (
      <AbsoluteFill style={{ alignItems: "center", ...placement }}>
        <SoloWord word={solo} t={t} fps={fps} look={look} accent={doc.style.accent} fontSize={fontSize} />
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
      {/* Words wrap like text, with a fixed gap, so a word's highlight or motion never shifts its neighbours. */}
      <div
        style={{
          maxWidth: "88%",
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "center",
          alignItems: "center",
          columnGap: "0.32em",
          rowGap: "0.08em",
          fontFamily,
          fontSize,
          lineHeight: 1.2,
          textTransform: look.uppercase ? "uppercase" : undefined,
          fontStyle: look.italic ? "italic" : undefined,
          opacity: motion.opacity,
          transform,
        }}
      >
        {line.words.map((w) => (
          <CaptionWord key={w.id} word={w} t={t} fps={fps} look={look} accent={doc.style.accent} fontSize={fontSize} />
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
  accent: string;
  fontSize: number;
}

const CaptionWord: React.FC<CaptionWordProps> = ({ word, t, fps, look, accent, fontSize }) => {
  const emphasised = (word.prosody?.emphasis ?? 0) >= EMPHASIS_THRESHOLD;
  const elongated = word.prosody?.elongated ?? false;
  const spoken = t >= word.start;
  const active = spoken && t < word.end;

  // A colour the creator (or the AI) set wins; the highlight is skipped so that colour stays readable.
  const chosenColor = word.style.color?.value;
  const onHighlight = active && look.highlight && !chosenColor;
  const color = chosenColor ?? (onHighlight ? look.onColor : active ? look.color : emphasised ? accent : look.textColor);
  const bold = word.style.bold?.value ?? emphasised;
  const size = word.style.scale?.value ?? (emphasised ? 1.22 : 1);

  // The word being said moves the emotion's way; elongated words stretch sideways while said.
  const move = active ? look.activeWord(Math.round((t - word.start) * fps), fps) : NO_MOTION;
  const stretch = elongated
    ? interpolate(t, [word.start, word.end], [1, 1.1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" })
    : 1;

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
        fontSize: `${size}em`,
        color,
        fontWeight: bold ? 900 : look.weight,
        letterSpacing: elongated ? "0.04em" : undefined,
        transform: [
          `translate(${move.translateX}em, ${move.translateY}em)`,
          `scale(${move.scale * stretch}, ${move.scale})`,
          `rotate(${move.rotate}deg)`,
        ].join(" "),
        transformOrigin: "center 70%",
        // Words not said yet are a little dimmer, so the eye follows along.
        opacity: spoken ? 1 : 0.78,
        // On the highlight the outline isn't needed; everywhere else it keeps text readable on any background.
        WebkitTextStroke: onHighlight ? undefined : `${Math.max(1.5, px * 0.09)}px ${look.stroke}`,
        paintOrder: "stroke fill",
        textShadow: onHighlight ? undefined : shadows.join(", "),
      }}
    >
      {word.style.stretch?.value ? stretchedText(word, t) : word.text}
    </span>
  );
};

// ---------- A word on its own ----------

/** How much bigger a solo word is than the line's text. */
const SOLO_SIZE = 2.6;

/** A word shown alone, big, punching in as it's said. Uses the emotion's case and glow. */
const SoloWord: React.FC<CaptionWordProps> = ({ word, t, fps, look, accent, fontSize }) => {
  const { width } = useVideoConfig();
  const text = word.style.stretch?.value ? stretchedText(word, t) : word.text;

  // As big as asked, but never wider than the frame (Poppins Black caps are about 0.7em per letter).
  const wanted = fontSize * SOLO_SIZE * (word.style.scale?.value ?? 1);
  const fits = (width * 0.88) / (Math.max(3, text.length) * 0.7);
  const size = Math.min(wanted, fits);

  const sinceStart = Math.max(0, Math.round((t - word.start) * fps));
  const punch = spring({ frame: sinceStart, fps, config: { damping: 11, stiffness: 240 } });
  const color = word.style.color?.value ?? accent;
  const glow = look.glow > 0 ? `, 0 0 ${size * 0.35}px ${look.color}` : "";

  return (
    <span
      style={{
        fontFamily,
        fontSize: size,
        fontWeight: 900,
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
