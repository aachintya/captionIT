// Uploading a video: pick or drop it, upload it, then open the editor (see App).
import { useRef, useState, type DragEvent } from "react";
import { uploadVideo } from "./api";

const VIDEO_EXTENSIONS = /\.(mp4|mov|m4v|webm|mkv)$/i;

function looksLikeVideo(file: File): boolean {
  return file.type.startsWith("video/") || VIDEO_EXTENSIONS.test(file.name);
}

/**
 * Picking and uploading a video, shared by the landing page's buttons and the drop zone.
 * `open()` shows the file picker; render `input` somewhere on the page.
 */
export function useUpload(onUploaded: (id: string) => void) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<number | null>(null); // null = not uploading
  const [error, setError] = useState<string | null>(null);
  const uploading = progress !== null;

  async function uploadFile(file?: File) {
    if (!file) return;
    if (!looksLikeVideo(file)) {
      setError("That doesn't look like a video. Try an MP4 or MOV.");
      return;
    }

    setError(null);
    setProgress(0);
    try {
      const { id } = await uploadVideo(file, setProgress);
      onUploaded(id);
    } catch (e) {
      setError((e as Error).message);
      setProgress(null);
    }
  }

  function open() {
    if (!uploading) fileInput.current?.click();
  }

  const input = (
    <input ref={fileInput} type="file" accept="video/*" hidden onChange={(e) => uploadFile(e.target.files?.[0])} />
  );

  return { open, uploadFile, input, progress, uploading, error };
}

/** A drop zone: drop a video on it or click it to pick one. */
export function UploadDrop({ upload }: { upload: ReturnType<typeof useUpload> }) {
  const [dragging, setDragging] = useState(false);
  const { progress, uploading, error } = upload;

  function handleDragOver(e: DragEvent) {
    e.preventDefault(); // allows dropping
    setDragging(true);
  }

  function handleDrop(e: DragEvent) {
    e.preventDefault(); // stops the browser opening the file
    setDragging(false);
    upload.uploadFile(e.dataTransfer.files[0]);
  }

  return (
    <div
      className={dragging ? "drop dragging" : "drop"}
      onClick={upload.open}
      onDragOver={handleDragOver}
      onDragLeave={() => setDragging(false)}
      onDrop={handleDrop}
    >
      {uploading ? (
        <>
          <h3>Uploading… {Math.round(progress! * 100)}%</h3>
          <div className="bar">
            <div style={{ width: `${progress! * 100}%` }} />
          </div>
        </>
      ) : (
        <>
          <h3>Drop your reel here</h3>
          <p>MP4 or MOV, up to 3 minutes. Hinglish, Hindi or English.</p>
          <button type="button" className="btn primary">Choose video</button>
        </>
      )}
      {error && <p className="error">{error}</p>}
    </div>
  );
}
