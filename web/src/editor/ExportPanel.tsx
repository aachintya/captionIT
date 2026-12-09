// Render the captioned MP4, show progress, and offer the download.
import { useState } from "react";
import type { CaptionDoc } from "@captionit/shared";
import { startExport, type Project } from "../api";
import { formatSeconds } from "./time";

interface ExportPanelProps {
  id: string;
  project: Project;
  doc: CaptionDoc;
  /** Called once the export is queued, so the editor starts polling for progress. */
  onStarted: () => void;
  /** false while edits are still on their way to the server; the export would miss them. */
  saved: boolean;
  /** A save failed: the export waits until the edits are retried or discarded. */
  saveFailed: boolean;
}

export function ExportPanel({ id, project, doc, onStarted, saved, saveFailed }: ExportPanelProps) {
  const [startError, setStartError] = useState<string | null>(null);

  const exp = project.export;
  const progress = exp.progress ?? 0;
  const inProgress = exp.status === "queued" || exp.status === "rendering";
  const finished = exp.status === "done";
  const failed = exp.status === "failed";
  // The doc has a version number; an export is current only if it was made from the latest one.
  const exportIsCurrent = finished && exp.version === doc.version;
  const captionsReady = doc.stages.transcript === "done" && Boolean(doc.video.src);

  async function handleExport() {
    setStartError(null);
    try {
      await startExport(id);
      onStarted();
    } catch (e) {
      setStartError((e as Error).message);
    }
  }

  let buttonLabel = "Export MP4";
  if (finished && !exportIsCurrent) buttonLabel = "Export again (captions changed)";
  if (!saved) buttonLabel = "Saving changes…";
  if (saveFailed) buttonLabel = "Retry or discard unsaved changes first";

  let progressLabel = `Rendering ${Math.round(progress * 100)}%`;
  if (exp.status === "queued") progressLabel = "Starting export…";

  let downloadLabel = "⬇ Download";
  if (!exportIsCurrent) downloadLabel += " previous export";

  const renderTime = project.timings.render;

  return (
    <div className="panel export">
      {inProgress ? (
        <>
          <span>{progressLabel}</span>
          <div className="bar">
            <div style={{ width: `${progress * 100}%` }} />
          </div>
        </>
      ) : (
        <button className="primary big" disabled={!captionsReady || !saved} onClick={handleExport}>
          {buttonLabel}
        </button>
      )}

      {finished && exp.url && (
        <a className="download" href={exp.url}>
          {downloadLabel}
        </a>
      )}
      {finished && renderTime !== undefined && <small>rendered in {formatSeconds(renderTime)}</small>}

      {failed && <p className="error">Export failed: {exp.error}</p>}
      {startError && <p className="error">Couldn't start the export: {startError}</p>}
    </div>
  );
}
