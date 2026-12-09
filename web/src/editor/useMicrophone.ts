// Recording a spoken command. One recording goes through:
//
//   start()  asks for the microphone (the browser may show a permission prompt), then records.
//            Resolves false if access was refused; nothing is recording then.
//   stop()   stops recording, releases the microphone (the browser's recording dot goes away)
//            and resolves with the audio.
//
// `recording` is true between the two.
import { useRef, useState } from "react";

export function useMicrophone() {
  const [recording, setRecording] = useState(false);
  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);

  async function start(): Promise<boolean> {
    const stream = await askForMicrophone();
    if (!stream) return false;

    const rec = new MediaRecorder(stream);
    chunks.current = [];
    rec.ondataavailable = (e) => chunks.current.push(e.data);
    recorder.current = rec;
    rec.start();
    setRecording(true);
    return true;
  }

  function stop(): Promise<Blob> {
    const rec = recorder.current!;
    return new Promise((resolve) => {
      // The recorder hands over its last audio, then fires onstop.
      rec.onstop = () => {
        releaseMicrophone(rec.stream);
        setRecording(false);
        resolve(new Blob(chunks.current, { type: rec.mimeType }));
      };
      rec.stop();
    });
  }

  return { recording, start, stop };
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
