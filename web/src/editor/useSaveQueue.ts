// Saving the editor's edits. Every edit (a list of ops) goes through these steps:
//
//   queued   added by a control. Waits SAVE_DELAY_MS for more edits, so dragging a slider is
//            one request, not one per pixel.
//   sent     sent to the server in one batch with every other queued edit. Only one batch is
//            in flight at a time; edits added meanwhile stay queued and go in the next batch.
//   saved    the server replied with its doc, which now includes the batch: onSaved(doc).
//   failed   the request failed. The batch is dropped and logged; the next poll or a reload
//            shows what the server has.
//
// Until an edit is saved or failed it is "pending": the editor draws it on top of the server's
// doc, so it shows at once (see useProject).
import { useCallback, useEffect, useRef, useState } from "react";
import type { CaptionDoc, Op } from "@captionit/shared";
import { patchDoc, patchDocOnLeave } from "../api";

/** How long to wait for more edits before sending. */
const SAVE_DELAY_MS = 250;

export function useSaveQueue(projectId: string, onSaved: (doc: CaptionDoc) => void) {
  // Pending ops, oldest first: the batch being sent, then the ops queued behind it.
  const [pending, setPending] = useState<Op[]>([]);
  // Ops not sent yet. A ref, not state: sending reads and empties it outside a render.
  const queued = useRef<Op[]>([]);
  const isSending = useRef(false);
  const sendTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const onSavedRef = useRef(onSaved);
  onSavedRef.current = onSaved;

  /** Empties the queue and returns what was in it. */
  function takeQueued(): Op[] {
    const ops = queued.current;
    queued.current = [];
    return ops;
  }

  // queued → sent → saved or failed
  const sendQueued = useCallback(async () => {
    clearTimeout(sendTimer.current);
    if (isSending.current) return; // the batch in flight sends the rest when it finishes
    if (queued.current.length === 0) return;

    const batch = takeQueued();
    isSending.current = true;
    try {
      const reply = await patchDoc(projectId, batch);
      onSavedRef.current(reply.doc); // saved
    } catch (error) {
      console.error("Couldn't save edits", error); // failed
    } finally {
      isSending.current = false;
      // Saved or failed, the batch is no longer pending: it was at the front.
      setPending((current) => current.slice(batch.length));
      if (queued.current.length > 0) void sendQueued(); // edits added while this batch was sent
    }
  }, [projectId]);

  // → queued
  const add = useCallback(
    (ops: Op[]) => {
      queued.current.push(...ops);
      setPending((current) => [...current, ...ops]);
      clearTimeout(sendTimer.current);
      sendTimer.current = setTimeout(sendQueued, SAVE_DELAY_MS);
    },
    [sendQueued],
  );

  // Leaving or reloading the page right after an edit still saves it. (A batch already in
  // flight finishes on its own.)
  useEffect(() => {
    function sendQueuedOnLeave() {
      if (queued.current.length === 0) return;
      patchDocOnLeave(projectId, takeQueued());
    }
    window.addEventListener("pagehide", sendQueuedOnLeave);
    return () => window.removeEventListener("pagehide", sendQueuedOnLeave);
  }, [projectId]);

  return { pending, add, allSaved: pending.length === 0 };
}
