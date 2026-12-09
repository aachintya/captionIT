// The CaptionDoc is the single source of truth for a reel's captions.
import type { CaptionLook } from "./look";

// The worker, the edit agent and the editor all change it only through patches (see patch.ts).

/** Who set a value. A value set by the user is never overwritten by the AI. */
export type By = "ai" | "user";

export interface Owned<T> {
  value: T;
  by: By;
}

export const EMOTIONS = [
  "neutral",
  "excited",
  "happy",
  "angry",
  "sad",
  "calm",
  "sarcastic",
  "surprised",
] as const;
export type Emotion = (typeof EMOTIONS)[number];

export const POSITIONS = ["top", "middle", "bottom"] as const;
export type Position = (typeof POSITIONS)[number];

export interface WordStyle {
  /** Overrides the emphasis heard in the audio: true = accent colour, bold, bigger; false = plain. */
  emphasis?: Owned<boolean>;
  color?: Owned<string>; // hex, e.g. "#FFD400"
  bold?: Owned<boolean>;
  scale?: Owned<number>; // 1 = normal size
  /** While the word is said it is shown on its own, big, then the rest of the line comes back. */
  solo?: Owned<boolean>;
  /** The word's vowel is drawn stretched while it is said: "sirf" reads "siiirf", "bhai" reads "bhaaai". */
  stretch?: Owned<boolean>;
}

/** Measured from the audio by python/prosody.py. Not editable; the style decides how it shows. */
export interface WordProsody {
  loudZ: number; // loudness vs the speaker's average, in standard deviations
  pitchZ: number; // pitch vs the speaker's average
  emphasis: number; // 0..1, how strongly the word was stressed
  elongated: boolean; // the word was stretched ("bhaaai")
}

export interface Word {
  id: string; // stable: "w0", "w1", ...
  text: string;
  start: number; // seconds
  end: number;
  prosody?: WordProsody;
  style: WordStyle;
}

export interface Line {
  id: string; // stable: "l0", "l1", ...
  words: Word[];
  emotion?: Owned<Emotion>;
  /** Where this line sits on screen. Unset = the global position (style.position). */
  position?: Owned<Position>;
  /** Average loudness/pitch of the line, used for the emotion label. */
  loudZ?: number;
  pitchZ?: number;
}

export interface GlobalStyle {
  position: Owned<Position>;
  font: string;
  /** Caption font size as a fraction of the video width. */
  size: number;
  /** Colour used for emphasised words when the user hasn't picked one. */
  accent: string;
  /** Fonts, sizes, upcoming words, shake and stretch. Unset = DEFAULT_LOOK (see look.ts). */
  look?: CaptionLook;
}

export type StageStatus = "pending" | "running" | "done" | "failed" | "skipped";

export interface CaptionDoc {
  version: number;
  video: {
    src: string; // URL the player and renderer load the video from
    width: number;
    height: number;
    fps: number;
    duration: number; // seconds
  };
  lines: Line[];
  style: GlobalStyle;
  /** Progressive preview: plain captions first, then emphasis, then emotion. */
  stages: {
    transcript: StageStatus;
    prosody: StageStatus;
    emotion: StageStatus;
  };
}

export const DEFAULT_STYLE: GlobalStyle = {
  position: { value: "bottom", by: "ai" },
  font: "Poppins",
  size: 0.068,
  accent: "#FFD400",
};
