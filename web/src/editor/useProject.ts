// Loads a project and keeps it up to date while the worker is busy.
//
// Edits from the editor's own controls show at once: the doc on screen is the server's doc with
// the not-yet-saved ops applied on top (the same applyPatch the server runs). Ops are sent in
// batches, so dragging a slider is one request, not one per pixel.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { applyPatch, type CaptionDoc, type Op } from "@captionit/shared";
import { getProject, patchDoc, type Project } from "../api";

const POLL_INTERVAL_MS = 1000;
/** How long the editor waits for more edits before saving. */
const SAVE_DELAY_MS = 250;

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
  const saving = useSaveQueue(id, (doc) => takeDoc(doc));

  // The doc can arrive from polling or from an edit response. Keep whichever is newer.
  const takeDoc = useCallback((incoming?: CaptionDoc) => {
    if (!incoming) return;
    setServerDoc((current) => {
      if (!current) return incoming;
      return incoming.version >= current.version ? incoming : current;
    });
  }, []);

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

  // What the editor shows: the saved doc plus the edits on their way to the server.
  // Every op is "set this value", so applying one the server already has changes nothing.
  const doc = useMemo(() => {
    if (!serverDoc || saving.unsaved.length === 0) return serverDoc;
    return applyPatch(serverDoc, saving.unsaved).doc;
  }, [serverDoc, saving.unsaved]);

  return { project, doc, loadError, refresh, takeDoc, applyOps: saving.add, saved: saving.unsaved.length === 0 };
}

/**
 * Ops waiting to be saved. `unsaved` holds both the ops being sent and the ops queued behind them;
 * an op leaves it only once the server's reply (which includes it) has been taken.
 */
function useSaveQueue(id: string, onSaved: (doc: CaptionDoc) => void) {
  const [unsaved, setUnsaved] = useState<Op[]>([]);
  const queued = useRef<Op[]>([]);
  const sending = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const onSavedRef = useRef(onSaved);
  onSavedRef.current = onSaved;

  const send = useCallback(async () => {
    clearTimeout(timer.current);
    if (sending.current || queued.current.length === 0) return;

    const batch = queued.current;
    queued.current = [];
    sending.current = true;
    try {
      const result = await patchDoc(id, batch);
      onSavedRef.current(result.doc);
    } catch (e) {
      console.error("Couldn't save edits", e); // the next poll or reload shows what the server has
    } finally {
      sending.current = false;
      setUnsaved((current) => current.slice(batch.length));
      if (queued.current.length > 0) void send();
    }
  }, [id]);

  const add = useCallback(
    async (ops: Op[]) => {
      queued.current.push(...ops);
      setUnsaved((current) => [...current, ...ops]);
      clearTimeout(timer.current);
      timer.current = setTimeout(send, SAVE_DELAY_MS);
    },
    [send],
  );

  // Leaving or reloading the page right after an edit still saves it.
  useEffect(() => {
    function saveNow() {
      if (queued.current.length === 0) return;
      void fetch(`/api/projects/${id}/doc`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ops: queued.current }),
        keepalive: true,
      });
      queued.current = [];
    }
    window.addEventListener("pagehide", saveNow);
    return () => window.removeEventListener("pagehide", saveNow);
  }, [id]);

  return { unsaved, add };
}
