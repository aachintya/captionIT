// Recording a spoken command. One recording goes through:
//
//   idle       nothing is happening.
//   starting   asking for the microphone (the browser may show a permission prompt).
//   recording  recording; stop() ends it.
//   stopping   the recorder is handing over its last audio; then back to idle.
//
// start() and stop() do nothing unless the mic is in the right state, so a fast double tap
// can't ask twice or start two recordings. The state lives in a ref as well as React state:
// a second tap can arrive before React re-renders.
//
// Leaving (the editor closes, or the page is hidden) cancels everything: a permission answer
// that arrives later is released at once, a recording is stopped, and nothing is sent.
import { useEffect, useRef, useState } from "react";

type MicState = "idle" | "starting" | "recording" | "stopping";

/** What start() did: "refused" means the browser or the user said no. */
export type StartResult = "started" | "refused" | "busy" | "cancelled";

export function useMicrophone() {
  const [state, setState] = useState<MicState>("idle");
  const stateNow = useRef<MicState>("idle");
  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const hasLeft = useRef(false);

  function moveTo(next: MicState) {
    stateNow.current = next;
    if (!hasLeft.current) setState(next);
  }

  async function start(): Promise<StartResult> {
    if (stateNow.current !== "idle") return "busy";
    moveTo("starting");

    const stream = await askForMicrophone();
    if (hasLeft.current) {
      if (stream) releaseMicrophone(stream); // the answer came after the editor closed
      return "cancelled";
    }
    if (!stream) {
      moveTo("idle");
      return "refused";
    }

    const rec = new MediaRecorder(stream);
    chunks.current = [];
    rec.ondataavailable = (e) => chunks.current.push(e.data);
    recorder.current = rec;
    rec.start();
    moveTo("recording");
    return "started";
  }

  /** The recorded audio, or null if nothing was recording or the editor closed meanwhile. */
  function stop(): Promise<Blob | null> {
    const rec = recorder.current;
    if (stateNow.current !== "recording" || !rec) return Promise.resolve(null);
    moveTo("stopping");

    return new Promise((resolve) => {
      // The recorder hands over its last audio, then fires onstop.
      rec.onstop = () => {
        releaseMicrophone(rec.stream);
        recorder.current = null;
        if (hasLeft.current) return resolve(null); // left while stopping: don't send
        moveTo("idle");
        resolve(new Blob(chunks.current, { type: rec.mimeType }));
      };
      rec.stop();
    });
  }

  // Leaving cancels: release the mic and make sure nothing is sent.
  useEffect(() => {
    hasLeft.current = false;
    function leave() {
      hasLeft.current = true;
      const rec = recorder.current;
      if (!rec) return; // idle, or still starting: start() releases the stream when it arrives
      if (rec.state === "recording") rec.stop();
      releaseMicrophone(rec.stream);
      recorder.current = null;
    }
    function comeBack(e: PageTransitionEvent) {
      if (!e.persisted) return;
      // Restored from the back/forward cache: usable again, starting from idle.
      hasLeft.current = false;
      moveTo("idle");
    }
    window.addEventListener("pagehide", leave);
    window.addEventListener("pageshow", comeBack);
    return () => {
      window.removeEventListener("pagehide", leave);
      window.removeEventListener("pageshow", comeBack);
      leave();
    };
  }, []);

  return {
    /** True from the moment recording starts until its audio is ready. */
    recording: state === "recording" || state === "stopping",
    /** Waiting for the permission answer, or for the last audio: the mic button does nothing. */
    busy: state === "starting" || state === "stopping",
    start,
    stop,
  };
}

/** The microphone's audio, or null if access was refused (or there is no microphone). */
async function askForMicrophone(): Promise<MediaStream | null> {
  try {
    return await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch {
    return null;
  }
}

/** Stops every track, which turns off the browser's recording indicator. */
function releaseMicrophone(stream: MediaStream) {
  stream.getTracks().forEach((track) => track.stop());
}
