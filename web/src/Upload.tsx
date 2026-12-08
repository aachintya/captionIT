// The first screen: drop or pick a video, upload it, then open the editor.
import { useRef, useState, type DragEvent } from "react";
import { uploadVideo } from "./api";

const VIDEO_EXTENSIONS = /\.(mp4|mov|m4v|webm|mkv)$/i;

function looksLikeVideo(file: File): boolean {
  return file.type.startsWith("video/") || VIDEO_EXTENSIONS.test(file.name);
}

export function Upload({ onUploaded }: { onUploaded: (id: string) => void }) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<number | null>(null); // null = not uploading
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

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

  function openFilePicker() {
    if (!uploading) fileInput.current?.click();
  }

  function handleDragOver(e: DragEvent) {
    e.preventDefault(); // allows dropping
    setDragging(true);
  }

  function handleDrop(e: DragEvent) {
    e.preventDefault(); // stops the browser opening the file
    setDragging(false);
    uploadFile(e.dataTransfer.files[0]);
  }

  return (
    <main className="upload">
      <div
        className={dragging ? "drop dragging" : "drop"}
        onClick={openFilePicker}
        onDragOver={handleDragOver}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
      >
        <input
          ref={fileInput}
          type="file"
          accept="video/*"
          hidden
          onChange={(e) => uploadFile(e.target.files?.[0])}
        />

        {uploading ? (
          <>
            <h1>Uploading… {Math.round(progress * 100)}%</h1>
            <div className="bar">
              <div style={{ width: `${progress * 100}%` }} />
            </div>
          </>
        ) : (
          <>
            <div className="drop-icon">⬆</div>
            <h1>Drop your reel here</h1>
            <p>MP4 or MOV, up to 3 minutes. Hinglish, Hindi or English.</p>
            <button className="primary">Choose video</button>
          </>
        )}

        {error && <p className="error">{error}</p>}
      </div>

      <ol className="how">
        <li><b>Upload</b> — captions appear in seconds, in Roman Hinglish.</li>
        <li><b>We listen</b> — stressed and stretched words pop; each line moves with its emotion.</li>
        <li><b>Just say it</b> — "free ko yellow karo", "last line angry", "captions upar".</li>
        <li><b>Export</b> — a ready-to-post MP4.</li>
      </ol>
    </main>
  );
}
