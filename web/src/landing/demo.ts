// The landing page demo: one analysed reel and one real voice edit, exported from a project by
// server/src/scripts/export-demo.ts. Everything here is drawn by the real caption renderer.
import { useEffect, useState, type RefObject } from "react";
import type { PlayerRef } from "@remotion/player";
import { applyPatch, lineAppears, PRESETS, type CaptionDoc, type Op } from "@captionit/shared";
import demo from "./demo.json";

/** The app's first pass: the captions exactly as analysis made them. */
export const DEMO_DOC = demo.doc as unknown as CaptionDoc;
/** The same reel after hand edits in the editor (see demo-edits.json), and the preset it was edited with. */
export const EDITED = demo.edited as unknown as { preset: string; ops: Op[] };
export const EDITED_BASE = applyPatch(DEMO_DOC, EDITED.ops).doc;

export const VERSIONS = [
  { id: "first-pass", label: "App's first pass", base: DEMO_DOC, preset: PRESETS[0].id },
  { id: "edited", label: "Edited", base: EDITED_BASE, preset: EDITED.preset },
] as const;
export type VersionId = (typeof VERSIONS)[number]["id"];

export const VOICE_EDIT = demo.voiceEdit as { command: string; reply: string; ops: Op[]; wordId: string };

export const FPS = DEMO_DOC.video.fps;
export const DURATION_FRAMES = Math.round(DEMO_DOC.video.duration * FPS);

/** A version of the demo drawn with a preset, and with each line's emotion or every line neutral. */
export function demoDoc(presetId: string, emotion: boolean, base: CaptionDoc = DEMO_DOC): CaptionDoc {
  const preset = PRESETS.find((p) => p.id === presetId) ?? PRESETS[0];
  let doc = applyPatch(base, [
    { op: "setLook", look: preset.look },
    { op: "setAccent", color: preset.accent, by: "user" },
  ]).doc;
  if (!emotion) {
    doc = { ...doc, lines: doc.lines.map((line) => ({ ...line, emotion: { value: "neutral", by: "user" } })) };
  }
  return doc;
}

/** The captions after the recorded voice edit. */
export const EDITED_DOC = applyPatch(DEMO_DOC, VOICE_EDIT.ops).doc;

/** The edited word and the moment around it worth replaying: from its line's start until the word has landed, before the next line. */
export const EDITED_WORD = DEMO_DOC.lines.flatMap((l) => l.words).find((w) => w.id === VOICE_EDIT.wordId)!;
const editedLine = DEMO_DOC.lines.find((l) => l.words.includes(EDITED_WORD))!;
const nextLine = DEMO_DOC.lines[DEMO_DOC.lines.indexOf(editedLine) + 1];
const landed = Math.max(EDITED_WORD.end, EDITED_WORD.start + 0.45) + 0.35;
export const MOMENT = {
  from: Math.max(0, Math.ceil(lineAppears(editedLine) * FPS)),
  to: Math.min(DURATION_FRAMES - 1, Math.ceil(landed * FPS), nextLine ? Math.floor(lineAppears(nextLine) * FPS) - 1 : Infinity),
};

/** Whether a player is playing, and its current frame. */
export function usePlayerState(ref: RefObject<PlayerRef | null>) {
  const [playing, setPlaying] = useState(false);
  const [frame, setFrame] = useState(0);
  const [muted, setMuted] = useState(true);

  useEffect(() => {
    const player = ref.current;
    if (!player) return;
    const onPlay = () => setPlaying(true);
    const onPause = () => setPlaying(false);
    const onFrame = (e: { detail: { frame: number } }) => setFrame(e.detail.frame);
    const onMute = (e: { detail: { isMuted: boolean } }) => setMuted(e.detail.isMuted);
    player.addEventListener("play", onPlay);
    player.addEventListener("pause", onPause);
    player.addEventListener("frameupdate", onFrame);
    player.addEventListener("mutechange", onMute);
    setPlaying(player.isPlaying());
    return () => {
      player.removeEventListener("play", onPlay);
      player.removeEventListener("pause", onPause);
      player.removeEventListener("frameupdate", onFrame);
      player.removeEventListener("mutechange", onMute);
    };
  }, [ref]);

  return { playing, frame, muted };
}
