// Loads a project and keeps it up to date while the worker is busy.
import { useCallback, useEffect, useState } from "react";
import type { CaptionDoc, Op } from "@captionit/shared";
import { getProject, patchDoc, type Project } from "../api";

const POLL_INTERVAL_MS = 1000;

/** True while the worker is still doing something we want to watch (analysis or an export). */
function isWorkerBusy(project: Project | null): boolean {
  if (!project) return true;
  if (project.status === "analyzing") return true;
  return project.export.status === "queued" || project.export.status === "rendering";
}

export function useProject(id: string) {
  const [project, setProject] = useState<Project | null>(null);
  const [doc, setDoc] = useState<CaptionDoc | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // The doc can arrive from polling or from an edit response. Keep whichever is newer.
  const takeDoc = useCallback((incoming?: CaptionDoc) => {
    if (!incoming) return;
    setDoc((current) => {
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

  /** Direct edits from the UI (buttons, dropdowns), applied on the server. */
  const applyOps = useCallback(
    async (ops: Op[]) => {
      const result = await patchDoc(id, ops);
      takeDoc(result.doc);
    },
    [id, takeDoc],
  );

  return { project, doc, loadError, refresh, takeDoc, applyOps };
}
