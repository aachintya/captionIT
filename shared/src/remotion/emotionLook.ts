import { interpolate, spring } from "remotion";
import type { Emotion } from "../types";

/**
 * How a line looks for as long as it is on screen, given its emotion.
 *
 * The entrance (animations.ts) only lasts a fraction of a second, so on its own a viewer
 * can't tell emotions apart. This look stays: the word being said is drawn in the emotion's
 * colour and moves in the emotion's way, and the whole line carries the emotion's type style.
 */
export interface EmotionLook {
  /** The emotion's colour: the highlight behind (or on) the word being said, and the glow. */
  color: string;
  /** Text colour of the word being said when it sits on the highlight. */
  onColor: string;
  /** Colour of the words that aren't being said. */
  textColor: string;
  /** true: the word being said sits on a rounded highlight. false: only its text takes the colour. */
  highlight: boolean;
  uppercase: boolean;
  italic: boolean;
  weight: 600 | 800 | 900;
  /** Outline colour; dark by default, tinted for angry. */
  stroke: string;
  /** Soft glow in the emotion's colour around the whole line (0 = none). */
  glow: number;
  /** How the word being said moves. */
  activeWord: (frame: number, fps: number) => WordMotion;
}

export interface WordMotion {
  scale: number;
  /** In em, so motion scales with the caption size. */
  translateY: number;
  translateX: number;
  rotate: number; // deg
}

const STILL: WordMotion = { scale: 1, translateY: 0, translateX: 0, rotate: 0 };
const CLAMP = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const DARK = "#000000";

/** 0 → 1 with a spring; lower damping overshoots more. */
const springIn = (frame: number, fps: number, damping: number, stiffness: number) =>
  spring({ frame, fps, config: { damping, stiffness } });

export const EMOTION_LOOKS: Record<Emotion, EmotionLook> = {
  neutral: {
    color: "#FFFFFF",
    onColor: DARK,
    textColor: "#FFFFFF",
    highlight: false,
    uppercase: false,
    italic: false,
    weight: 800,
    stroke: DARK,
    glow: 0,
    activeWord: () => ({ ...STILL, scale: 1.06 }),
  },

  excited: {
    color: "#FF2E63",
    onColor: "#FFFFFF",
    textColor: "#FFFFFF",
    highlight: true,
    uppercase: true,
    italic: false,
    weight: 900,
    stroke: DARK,
    glow: 0,
    // Pops in big and bounces back as each word is said.
    // Jumps up and bounces back as each word is said. It moves up rather than growing,
    // because growth doesn't make room and the highlight would cover the next word.
    activeWord: (frame, fps) => ({
      ...STILL,
      scale: 1.05,
      translateY: -0.22 * (1 - springIn(frame, fps, 8, 260)),
    }),
  },

  happy: {
    color: "#FFC83D",
    onColor: "#1A1200",
    textColor: "#FFFFFF",
    highlight: true,
    uppercase: false,
    italic: false,
    weight: 900,
    stroke: DARK,
    glow: 0,
    // Hops up and lands.
    activeWord: (frame, fps) => {
      const s = springIn(frame, fps, 7, 200);
      return { ...STILL, scale: 1.08, translateY: -0.18 * Math.sin(Math.PI * Math.min(1, s)) };
    },
  },

  angry: {
    color: "#E0201B",
    onColor: "#FFFFFF",
    textColor: "#FFFFFF",
    highlight: true,
    uppercase: true,
    italic: false,
    weight: 900,
    stroke: "#5A0000",
    glow: 0.35,
    // Shakes hard while it's said, dying out over a quarter second.
    activeWord: (frame, fps) => {
      const decay = interpolate(frame, [0, fps * 0.25], [1, 0.25], CLAMP);
      return {
        scale: 1.12,
        translateY: 0,
        translateX: Math.sin(frame * 2.6) * 0.06 * decay,
        rotate: Math.sin(frame * 1.9) * 3 * decay,
      };
    },
  },

  sad: {
    color: "#7FA6D9",
    onColor: DARK,
    textColor: "#D6E2F2",
    highlight: false,
    uppercase: false,
    italic: false,
    weight: 600,
    stroke: "#0B1830",
    glow: 0.25,
    // Sinks slowly; no bounce.
    activeWord: (frame, fps) => ({
      ...STILL,
      translateY: interpolate(frame, [0, fps * 0.4], [0, 0.08], CLAMP),
    }),
  },

  calm: {
    color: "#5FE3C8",
    onColor: DARK,
    textColor: "#F0FFFA",
    highlight: false,
    uppercase: false,
    italic: false,
    weight: 600,
    stroke: "#06231E",
    glow: 0.2,
    // Breathes in gently.
    activeWord: (frame, fps) => ({ ...STILL, scale: interpolate(frame, [0, fps * 0.3], [1, 1.05], CLAMP) }),
  },

  sarcastic: {
    color: "#8A5CFF",
    onColor: "#FFFFFF",
    textColor: "#FFFFFF",
    highlight: true,
    uppercase: false,
    italic: true,
    weight: 800,
    stroke: DARK,
    glow: 0,
    // Tilts one way, then the other: an eye-roll.
    activeWord: (frame, fps) => ({ ...STILL, scale: 1.06, rotate: -6 * Math.cos((frame / fps) * Math.PI * 2.5) }),
  },

  surprised: {
    color: "#00B8FF",
    onColor: "#FFFFFF",
    textColor: "#FFFFFF",
    highlight: true,
    uppercase: true,
    italic: false,
    weight: 900,
    stroke: DARK,
    glow: 0,
    // Starts huge and snaps down to size.
    // Peaks at 1.15x: any bigger and the highlight covers the neighbouring words.
    activeWord: (frame, fps) => ({ ...STILL, scale: 1.05 + 0.1 * (1 - springIn(frame, fps, 12, 300)) }),
  },
};
