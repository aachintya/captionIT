import { interpolate, spring } from "remotion";
import type { Emotion } from "../types";

export interface LineMotion {
  opacity: number;
  translateX: number; // px
  translateY: number; // px
  scale: number;
  rotate: number; // deg
}

/** Where every line ends up once its entrance is over. Each emotion overrides only what it animates. */
const AT_REST: LineMotion = { opacity: 1, translateX: 0, translateY: 0, scale: 1, rotate: 0 };

const CLAMP = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;

/** Starts at 0.35 rather than 0, so there's never a blank frame between lines. */
const FADE_FROM = 0.35;

/**
 * How a caption line enters, given its emotion.
 * `frame` is frames since the line appeared; `unit` is a size in px (≈ font size) so motion scales with the video.
 */
export function lineMotion(emotion: Emotion, frame: number, fps: number, unit: number): LineMotion {
  /** 0.35 → 1 over `frames` frames. */
  const fade = (frames: number) => interpolate(frame, [0, frames], [FADE_FROM, 1], CLAMP);
  /** 0 → 1 with a spring; lower damping overshoots more. */
  const pop = (damping: number, stiffness = 180) => spring({ frame, fps, config: { damping, stiffness } });

  switch (emotion) {
    case "excited": {
      // Grows from small with a bouncy overshoot, rising into place.
      const s = pop(9, 220);
      return {
        ...AT_REST,
        opacity: fade(4),
        translateY: (1 - s) * unit * 0.6,
        scale: 0.55 + 0.45 * s,
      };
    }

    case "happy": {
      // Hops up from below with a slight tilt.
      const s = pop(7, 160);
      return {
        ...AT_REST,
        opacity: fade(5),
        translateY: (1 - s) * unit,
        scale: 0.9 + 0.1 * s,
        rotate: (1 - s) * -3,
      };
    }

    case "angry": {
      // Hard shake that dies out over ~0.5s, with a slight punch-in.
      const decay = interpolate(frame, [0, fps * 0.5], [1, 0], CLAMP);
      return {
        ...AT_REST,
        opacity: fade(2),
        translateX: Math.sin(frame * 2.4) * unit * 0.18 * decay,
        scale: 1 + 0.12 * decay,
        rotate: Math.sin(frame * 1.7) * 2 * decay,
      };
    }

    case "sad": {
      // Slow fade, drifting down from above; stays slightly see-through.
      const t = fade(fps * 0.45);
      return {
        ...AT_REST,
        opacity: t * 0.94,
        translateY: (1 - t) * -unit * 0.5,
      };
    }

    case "calm": {
      // Gentle fade and settle.
      const t = fade(fps * 0.3);
      return {
        ...AT_REST,
        opacity: t,
        translateY: (1 - t) * unit * 0.15,
        scale: 0.97 + 0.03 * t,
      };
    }

    case "sarcastic": {
      // Swings in from a tilt, then keeps a slow wobble.
      const s = pop(6, 120);
      return {
        ...AT_REST,
        opacity: fade(5),
        rotate: -5 + 5 * s + Math.sin(frame / 6) * 0.8,
      };
    }

    case "surprised": {
      // Starts big and snaps down to size.
      const s = pop(12, 260);
      return {
        ...AT_REST,
        opacity: fade(3),
        scale: 1.5 - 0.5 * s,
      };
    }

    case "neutral":
    default: {
      // Quick fade, rising slightly.
      const t = fade(6);
      return {
        ...AT_REST,
        opacity: t,
        translateY: (1 - t) * unit * 0.3,
      };
    }
  }
}
