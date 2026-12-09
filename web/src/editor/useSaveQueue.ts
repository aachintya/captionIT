// Saving the editor's edits. Every edit (a list of ops) goes through these steps:
//
//   queued   added by a control. Waits SAVE_DELAY_MS for more edits, so dragging a slider is
//            one request, not one per pixel.
//   sent     sent to the server in one batch with every other queued edit. Only one batch is
//            in flight at a time; edits added meanwhile stay queued and go in the next batch.
//   saved    the server replied with its doc, which now includes the batch: onSaved(doc).
//   failed   the request failed. The batch goes back to the front of the queue, ahead of edits
//            made since, and sending pauses until retry() (send everything again, in the order
//            it was made, so the latest choice still wins) or discard() (drop every unsaved edit).
//
// Until an edit is saved or discarded it is "pending": the editor draws it on top of the
// server's doc, so it shows at once (see useProject).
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
  // A save failed: nothing is sent until retry() or discard(). State for the UI, a ref for sendQueued.
  const [failed, setFailed] = useState(false);
  const hasFailed = useRef(false);
  const sendTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const onSavedRef = useRef(onSaved);
  onSavedRef.current = onSaved;

  /** Empties the queue and returns what was in it. */
  function takeQueued(): Op[] {
    const ops = queued.current;
    queued.current = [];
    return ops;
  }

  function setFailedTo(value: boolean) {
    hasFailed.current = value;
    setFailed(value);
  }

  // queued → sent → saved or failed
  const sendQueued = useCallback(async () => {
    clearTimeout(sendTimer.current);
    if (isSending.current) return; // the batch in flight sends the rest when it finishes
    if (hasFailed.current) return; // waits for retry() or discard()
    if (queued.current.length === 0) return;

    const batch = takeQueued();
    isSending.current = true;
    let savedDoc: CaptionDoc | undefined;
    try {
      savedDoc = (await patchDoc(projectId, batch)).doc;
    } catch (error) {
      console.error("Couldn't save edits", error);
    }
    isSending.current = false;

    if (savedDoc) {
      // saved: the batch was at the front of pending
      onSavedRef.current(savedDoc);
      setPending((current) => current.slice(batch.length));
      if (queued.current.length > 0) void sendQueued(); // edits added while this batch was sent
    } else {
      // failed: keep the batch pending, in front of edits made since
      queued.current = [...batch, ...queued.current];
      setFailedTo(true);
    }
  }, [projectId]);

  /** failed → sent: sends the failed batch and everything after it, in order. */
  const retry = useCallback(() => {
    setFailedTo(false);
    void sendQueued();
  }, [sendQueued]);

  /** failed → gone: drops every unsaved edit, so the editor shows what the server has. */
  const discard = useCallback(() => {
    clearTimeout(sendTimer.current);
    queued.current = [];
    setPending([]);
    setFailedTo(false);
  }, []);

  // → queued
  const add = useCallback(
    (ops: Op[]) => {
      queued.current.push(...ops);
      setPending((current) => [...current, ...ops]);
      clearTimeout(sendTimer.current);
      if (hasFailed.current) return; // stays queued behind the failed batch until retry()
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

  return { pending, add, allSaved: pending.length === 0, failed, retry, discard };
}
