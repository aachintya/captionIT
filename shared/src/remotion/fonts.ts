// Loads every font a caption look can pick (FONT_WEIGHTS in look.ts), only the weights offered
// and only Latin letters. Remotion waits for these before it renders a frame, so the export
// never draws a fallback font.
import { loadFont as poppins } from "@remotion/google-fonts/Poppins";
import { loadFont as inter } from "@remotion/google-fonts/Inter";
import { loadFont as montserrat } from "@remotion/google-fonts/Montserrat";
import { loadFont as spaceGrotesk } from "@remotion/google-fonts/SpaceGrotesk";
import { loadFont as anton } from "@remotion/google-fonts/Anton";
import { loadFont as bebasNeue } from "@remotion/google-fonts/BebasNeue";
import { loadFont as bangers } from "@remotion/google-fonts/Bangers";
import { loadFont as dmSerifDisplay } from "@remotion/google-fonts/DMSerifDisplay";
import type { FontName } from "../look";

const latin = ["latin"] as const;
const HEAVY = ["400", "600", "800", "900"] as const;

poppins("italic", { weights: ["800"], subsets: [...latin] }); // sarcastic lines are italic

export const FONT_FAMILY: Record<FontName, string> = {
  Poppins: poppins("normal", { weights: [...HEAVY], subsets: [...latin] }).fontFamily,
  Inter: inter("normal", { weights: [...HEAVY], subsets: [...latin] }).fontFamily,
  Montserrat: montserrat("normal", { weights: [...HEAVY], subsets: [...latin] }).fontFamily,
  "Space Grotesk": spaceGrotesk("normal", { weights: ["400", "500", "700"], subsets: [...latin] }).fontFamily,
  Anton: anton("normal", { weights: ["400"], subsets: [...latin] }).fontFamily,
  "Bebas Neue": bebasNeue("normal", { weights: ["400"], subsets: [...latin] }).fontFamily,
  Bangers: bangers("normal", { weights: ["400"], subsets: [...latin] }).fontFamily,
  "DM Serif Display": dmSerifDisplay("normal", { weights: ["400"], subsets: [...latin] }).fontFamily,
};
