// The editor screen for one project.
//
// Left column:   Preview         video with captions, as it will export
//                AnalysisStages  Captions → Emphasis → Emotion progress
// Right column:  CommandPanel    type or speak an edit ("free ko yellow karo")
//                StylePanel      no-AI controls: the caption look (presets, fonts, motion) or one word
//                LinesPanel      transcript: search, jump to a caption, pick a word, set emotions
//                ExportPanel     render and download the MP4
//
// This file only wires the panels together. Loading and polling the project
// lives in useProject; each panel lives in its own file.
import { useEffect, useRef, useState } from "react";
import type { PlayerRef } from "@remotion/player";
import { thisLine, type Word } from "@captionit/shared";
import { AnalysisStages } from "./AnalysisStages";
import { CommandPanel } from "./CommandPanel";
import { ExportPanel } from "./ExportPanel";
import { LinesPanel } from "./LinesPanel";
import { Preview, usePlayerTime } from "./Preview";
import { StylePanel } from "./StylePanel";
import { useProject } from "./useProject";

export function Editor({ id }: { id: string }) {
  const { project, doc, loadError, refresh, takeDoc, applyOps, saved, saveFailed, retrySave, discardUnsaved } =
    useProject(id);
  const player = useRef<PlayerRef>(null);
  const currentTime = usePlayerTime(player, doc?.video);
  // The word picked in the transcript. Remembered when switching back to "All captions",
  // so the "This word" tab can return to it.
  const [pickedWordId, setPickedWordId] = useState<string>();
  const [editingWord, setEditingWord] = useState(false);

  // Escape leaves word editing (unless typing in a field, where Escape means "undo my typing").
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement;
      if (e.key === "Escape" && !typing) setEditingWord(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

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

  // Look the picked word up in the latest doc, so its controls show the current style.
  const pickedLine = doc.lines.find((line) => line.words.some((w) => w.id === pickedWordId));
  const picked = pickedLine && { line: pickedLine, word: pickedLine.words.find((w) => w.id === pickedWordId)! };
  const selected = editingWord ? picked : undefined;

  function seekTo(seconds: number) {
    player.current?.pause();
    // Round up: the frame must be at or after the start, or the word isn't on screen yet.
    player.current?.seekTo(Math.ceil(seconds * fps));
  }

  function selectWord(word: Word) {
    setPickedWordId(word.id);
    setEditingWord(true);
    seekTo(word.start);
  }

  return (
    <main className="editor">
      <section className="preview">
        <Preview doc={doc} project={project} playerRef={player} />
        <AnalysisStages project={project} doc={doc} />
      </section>

      <section className="side">
        {project.status === "failed" && <p className="error">{project.error}</p>}
        {saveFailed && (
          <div className="panel save-failed" role="alert">
            <span>Couldn’t save changes.</span>
            <button onClick={retrySave}>Retry</button>
            <button onClick={discardUnsaved}>Discard</button>
          </div>
        )}
        <CommandPanel id={id} doc={doc} onDoc={takeDoc} thisLine={target} />
        <StylePanel
          doc={doc}
          selected={selected}
          canPickWord={Boolean(picked)}
          pickedText={picked?.word.text}
          onSelectAll={() => setEditingWord(false)}
          onSelectWord={() => picked && selectWord(picked.word)}
          onOps={applyOps}
        />
        <LinesPanel
          doc={doc}
          thisLine={target}
          selectedWordId={selected?.word.id}
          onSeek={seekTo}
          onSelectWord={selectWord}
          onOps={applyOps}
        />
        <ExportPanel
          id={id}
          project={project}
          doc={doc}
          onStarted={refresh}
          saved={saved}
          saveFailed={saveFailed}
        />
      </section>
    </main>
  );
}
