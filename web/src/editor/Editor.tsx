// The editor screen for one project.
//
// Left column:   Preview         video with captions, as it will export
//                AnalysisStages  Captions → Emphasis → Emotion progress
// Right column:  CommandPanel    type or speak an edit ("free ko yellow karo")
//                QuickControls   position and highlight colour, no AI
//                LinesPanel      transcript: jump to a line, fix words, set emotions
//                ExportPanel     render and download the MP4
//
// This file only wires the panels together. Loading and polling the project
// lives in useProject; each panel lives in its own file.
import { useRef } from "react";
import type { PlayerRef } from "@remotion/player";
import { thisLine } from "@captionit/shared";
import { AnalysisStages } from "./AnalysisStages";
import { CommandPanel } from "./CommandPanel";
import { ExportPanel } from "./ExportPanel";
import { LinesPanel } from "./LinesPanel";
import { Preview, usePlayerTime } from "./Preview";
import { QuickControls } from "./QuickControls";
import { useProject } from "./useProject";

export function Editor({ id }: { id: string }) {
  const { project, doc, loadError, refresh, takeDoc, applyOps, saved } = useProject(id);
  const player = useRef<PlayerRef>(null);
  const currentTime = usePlayerTime(player, doc?.video);

  if (loadError) {
    return (
      <main className="center">
        <p className="error">{loadError}</p>
      </main>
    );
  }
  if (!project || !doc) {
    return (
      <main className="center">
        <p>Loading…</p>
      </main>
    );
  }

  const fps = doc.video.fps;
  // What "is line" means right now: the line on screen, or in a silent gap the last one shown.
  const target = thisLine(doc.lines, currentTime);

  function seekTo(seconds: number) {
    player.current?.seekTo(Math.round(seconds * fps));
  }

  return (
    <main className="editor">
      <section className="preview">
        <Preview doc={doc} project={project} playerRef={player} />
        <AnalysisStages project={project} doc={doc} />
      </section>

      <section className="side">
        {project.status === "failed" && <p className="error">{project.error}</p>}
        <CommandPanel id={id} doc={doc} onDoc={takeDoc} thisLine={target} />
        <QuickControls doc={doc} onOps={applyOps} />
        <LinesPanel doc={doc} thisLine={target} onSeek={seekTo} onOps={applyOps} />
        <ExportPanel id={id} project={project} doc={doc} onStarted={refresh} saved={saved} />
      </section>
    </main>
  );
}
