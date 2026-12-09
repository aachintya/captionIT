// The caption look: how normal and stressed words are drawn, how upcoming words show, and how
// strong the shake and stretch effects are. Saved in the doc (style.look), so the editor preview
// and the exported MP4 draw the same thing.
//
// Emotions still add their own colour, case, highlight and motion on top; the look sets the type,
// and the shake/stretch amounts scale the emotion's motion.

/** Fonts the renderer loads (see remotion/fonts.ts), with the weights loaded for each. */
export const FONT_WEIGHTS = {
  Poppins: [400, 600, 800, 900],
  Inter: [400, 600, 800, 900],
  Montserrat: [400, 600, 800, 900],
  "Space Grotesk": [400, 500, 700],
  Anton: [400],
  "Bebas Neue": [400],
  Bangers: [400],
  "DM Serif Display": [400],
} as const satisfies Record<string, readonly number[]>;

export type FontName = keyof typeof FONT_WEIGHTS;
export const FONTS = Object.keys(FONT_WEIGHTS) as FontName[];

export const UPCOMING = ["show", "dim", "hide"] as const;
/** Words of the line not said yet: shown in full, dimmed, or hidden until they're said. */
export type Upcoming = (typeof UPCOMING)[number];

export interface TextLook {
  font: FontName;
  weight: number;
  /** null = the line's emotion colour (stressed words: the highlight colour, style.accent). */
  color: string | null;
  /** Normal words: × the base caption size. Stressed words: × the normal words' size. */
  size: number;
}

export interface CaptionLook {
  normal: TextLook;
  /** Stressed words: emphasised in the audio, or set to emphasised by the creator. */
  stressed: TextLook;
  upcoming: Upcoming;
  /** × the motion of the word being said and of each line's entrance. 0 = still. */
  shake: number;
  /** × how far stretched words stretch ("bhaaai"). 0 = no stretch. */
  stretch: number;
}

export const LIMITS = {
  normalSize: [0.6, 1.6],
  stressedSize: [0.8, 2],
  shake: [0, 2],
  stretch: [0, 2],
} as const;

/** How dim an upcoming word is with upcoming: "dim". */
export const DIM_OPACITY = 0.5;

// ---------- Presets ----------

export interface Preset {
  id: string;
  name: string;
  description: string;
  look: CaptionLook;
  /** Stressed-word colour; stored as style.accent, which the AI's "highlight colour" also sets. */
  accent: string;
}

export const PRESETS: Preset[] = [
  {
    id: "punchy",
    name: "Punchy",
    description: "Heavy Poppins, yellow stressed words, everything moves",
    accent: "#FFD400",
    look: {
      normal: { font: "Poppins", weight: 800, color: null, size: 1 },
      stressed: { font: "Poppins", weight: 900, color: null, size: 1.22 },
      upcoming: "dim",
      shake: 1,
      stretch: 1,
    },
  },
  {
    id: "clean",
    name: "Clean",
    description: "Small, calm Inter subtitles in white, cyan stresses, no shake",
    accent: "#5CE1FF",
    look: {
      normal: { font: "Inter", weight: 600, color: "#FFFFFF", size: 0.78 },
      stressed: { font: "Inter", weight: 900, color: null, size: 1.05 },
      upcoming: "show",
      shake: 0,
      stretch: 0.3,
    },
  },
  {
    id: "loud",
    name: "Loud",
    description: "Tall Bebas Neue, red comic-book stresses, words appear as said",
    accent: "#FF3B30",
    look: {
      normal: { font: "Bebas Neue", weight: 400, color: "#FFFFFF", size: 1.3 },
      stressed: { font: "Bangers", weight: 400, color: null, size: 1.45 },
      upcoming: "hide",
      shake: 1.8,
      stretch: 1.7,
    },
  },
];

/** Docs saved before looks existed draw with this, which matches how they looked then. */
export const DEFAULT_LOOK: CaptionLook = PRESETS[0].look;

/** The preset this look and accent match exactly, if any ("custom" once anything is changed). */
export function matchingPreset(look: CaptionLook, accent: string): Preset | undefined {
  return PRESETS.find(
    (p) =>
      p.accent.toUpperCase() === accent.toUpperCase() &&
      sameText(p.look.normal, look.normal) &&
      sameText(p.look.stressed, look.stressed) &&
      p.look.upcoming === look.upcoming &&
      p.look.shake === look.shake &&
      p.look.stretch === look.stretch,
  );
}

// Field by field: a look read back from the database can list its keys in another order.
function sameText(a: TextLook, b: TextLook): boolean {
  return a.font === b.font && a.weight === b.weight && a.color === b.color && a.size === b.size;
}

// ---------- Changing a look ----------

export interface LookChange {
  normal?: Partial<TextLook>;
  stressed?: Partial<TextLook>;
  upcoming?: Upcoming;
  shake?: number;
  stretch?: number;
}

/** The look with the change applied, every value checked: unknown fonts, weights or numbers out of range are fixed. */
export function changeLook(current: CaptionLook | undefined, change: LookChange): CaptionLook {
  const base = current ?? DEFAULT_LOOK;
  return {
    normal: cleanText({ ...base.normal, ...change.normal }, LIMITS.normalSize),
    stressed: cleanText({ ...base.stressed, ...change.stressed }, LIMITS.stressedSize),
    upcoming: UPCOMING.includes(change.upcoming as Upcoming) ? change.upcoming! : base.upcoming,
    shake: clamp(change.shake ?? base.shake, LIMITS.shake),
    stretch: clamp(change.stretch ?? base.stretch, LIMITS.stretch),
  };
}

function cleanText(text: TextLook, sizeRange: readonly [number, number]): TextLook {
  const font = text.font in FONT_WEIGHTS ? text.font : DEFAULT_LOOK.normal.font;
  const weights: readonly number[] = FONT_WEIGHTS[font];
  // The closest weight this font has.
  const weight = weights.reduce((best, w) => (Math.abs(w - text.weight) < Math.abs(best - text.weight) ? w : best));
  const color = typeof text.color === "string" && /^#[0-9A-F]{6}$/i.test(text.color) ? text.color.toUpperCase() : null;
  return { font, weight, color, size: clamp(text.size, sizeRange) };
}

function clamp(value: number, [min, max]: readonly [number, number]): number {
  if (!Number.isFinite(value)) return min;
  return Math.round(Math.min(max, Math.max(min, value)) * 100) / 100;
}
