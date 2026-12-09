// Loads a project and keeps it up to date while the worker is busy.
//
// Edits from the editor's own controls show at once: the doc on screen is the server's doc with
// the pending edits applied on top (the same applyPatch the server runs). Saving them is
// useSaveQueue's job.
import { useCallback, useEffect, useMemo, useState } from "react";
import { applyPatch, type CaptionDoc } from "@captionit/shared";
import { getProject, type Project } from "../api";
import { useSaveQueue } from "./useSaveQueue";

const POLL_INTERVAL_MS = 1000;

/** True while the worker is still doing something we want to watch (analysis or an export). */
function isWorkerBusy(project: Project | null): boolean {
  if (!project) return true;
  if (project.status === "analyzing") return true;
  return project.export.status === "queued" || project.export.status === "rendering";
}

export function useProject(id: string) {
  const [project, setProject] = useState<Project | null>(null);
  const [serverDoc, setServerDoc] = useState<CaptionDoc | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // The doc can arrive from polling, a command, or a save. Keep whichever is newer.
  const takeDoc = useCallback((incoming?: CaptionDoc) => {
    if (!incoming) return;
    setServerDoc((current) => {
      if (!current) return incoming;
      return incoming.version >= current.version ? incoming : current;
    });
  }, []);

  const saveQueue = useSaveQueue(id, takeDoc);

  const refresh = useCallback(async () => {
    try {
      const latest = await getProject(id);
      setProject(latest);
      takeDoc(latest.doc);
    } catch (e) {
      setLoadError((e as Error).message);
    }
  }, [id, takeDoc]);

  // Poll while the worker is busy, so captions, emphasis and emotion appear as each stage finishes.
  const busy = isWorkerBusy(project);
  useEffect(() => {
    refresh();
    if (!busy) return;
    const timer = setInterval(refresh, POLL_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [refresh, busy]);

  // What the editor shows: the server's doc plus the pending edits.
  // Every op is "set this value", so applying one the server already has changes nothing.
  const { pending } = saveQueue;
  const doc = useMemo(() => {
    if (!serverDoc || pending.length === 0) return serverDoc;
    return applyPatch(serverDoc, pending).doc;
  }, [serverDoc, pending]);

  return {
    project,
    doc,
    loadError,
    refresh,
    takeDoc,
    applyOps: saveQueue.add,
    saved: saveQueue.allSaved,
    saveFailed: saveQueue.failed,
    retrySave: saveQueue.retry,
    discardUnsaved: saveQueue.discard,
  };
}
