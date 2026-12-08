// Colour names creators actually say, in English and Hindi, mapped to caption-friendly hex values.

const YELLOW = "#FFD400";
const RED = "#FF3B30";
const GREEN = "#34C759";
const BLUE = "#0A84FF";
const WHITE = "#FFFFFF";
const BLACK = "#111111";
const PINK = "#FF4FA3";
const ORANGE = "#FF9500";
const PURPLE = "#AF52DE";
const CYAN = "#32D7FF";
const GOLD = "#FFC83D";

const NAMED: Record<string, string> = {
  yellow: YELLOW, peela: YELLOW, pila: YELLOW,
  red: RED, laal: RED, lal: RED,
  green: GREEN, hara: GREEN, hari: GREEN,
  blue: BLUE, neela: BLUE, nila: BLUE,
  white: WHITE, safed: WHITE, safaid: WHITE,
  black: BLACK, kaala: BLACK, kala: BLACK,
  pink: PINK, gulabi: PINK,
  orange: ORANGE, narangi: ORANGE, santri: ORANGE,
  purple: PURPLE, baingani: PURPLE,
  cyan: CYAN,
  gold: GOLD, sunehra: GOLD,
};

/** Accepts "#ffd400", "ffd400", "#fd0", "yellow", "peela"; returns "#RRGGBB" or null. */
export function normalizeColor(input: string): string | null {
  const name = input.trim().toLowerCase();
  if (NAMED[name]) return NAMED[name];

  const hex = name.replace(/^#/, "");
  if (/^[0-9a-f]{6}$/.test(hex)) {
    return `#${hex.toUpperCase()}`;
  }
  if (/^[0-9a-f]{3}$/.test(hex)) {
    const doubled = hex.split("").map((digit) => digit + digit).join(""); // "fd0" -> "ffdd00"
    return `#${doubled.toUpperCase()}`;
  }
  return null;
}
