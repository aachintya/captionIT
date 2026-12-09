// Uploading a video: pick or drop it, choose whose Groq key to use, upload it, then open the editor (see App).
import { useEffect, useRef, useState, type DragEvent, type FormEvent } from "react";
import { checkGroqKey, uploadVideo } from "./api";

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
  const [picked, setPicked] = useState<File | null>(null); // waiting for the Groq key choice
  const uploading = progress !== null;

  /** A file was picked or dropped: ask whose Groq key to use before uploading it. */
  function uploadFile(file?: File) {
    if (fileInput.current) fileInput.current.value = ""; // so picking the same file again still fires
    if (!file) return;
    if (!looksLikeVideo(file)) {
      setError("That doesn't look like a video. Try an MP4 or MOV.");
      return;
    }
    setError(null);
    setPicked(file);
  }

  async function startUpload(groqKey: string | null) {
    const file = picked;
    setPicked(null);
    if (!file) return;

    setProgress(0);
    try {
      const { id } = await uploadVideo(file, groqKey, setProgress);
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

  const dialog = picked && (
    <GroqKeyDialog fileName={picked.name} onChoose={startUpload} onCancel={() => setPicked(null)} />
  );

  return { open, uploadFile, input, dialog, progress, uploading, error };
}

// ---------- Whose Groq key ----------

const KEY_STORAGE = "captionit.groqKey";
const GROQ_KEYS_URL = "https://console.groq.com/keys";

/**
 * Asked before each upload: the creator's own Groq key (edits and emotion labels run on it), or the
 * shared default key, which everyone's edits count against. A working key is remembered in this browser.
 */
function GroqKeyDialog({
  fileName,
  onChoose,
  onCancel,
}: {
  fileName: string;
  onChoose: (groqKey: string | null) => void;
  onCancel: () => void;
}) {
  const [key, setKey] = useState(() => localStorage.getItem(KEY_STORAGE) ?? "");
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !checking && onCancel();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [checking, onCancel]);

  async function useOwnKey(e: FormEvent) {
    e.preventDefault();
    const trimmed = key.trim();
    if (!trimmed) {
      setError("Paste your Groq API key, or use the default key.");
      return;
    }
    setChecking(true);
    setError(null);
    try {
      await checkGroqKey(trimmed);
      localStorage.setItem(KEY_STORAGE, trimmed);
      onChoose(trimmed);
    } catch (e) {
      setError((e as Error).message);
      setChecking(false);
    }
  }

  return (
    <div className="key-backdrop" onClick={() => !checking && onCancel()}>
      <form
        className="key-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="key-title"
        onClick={(e) => e.stopPropagation()}
        onSubmit={useOwnKey}
      >
        <p className="key-file">{fileName}</p>
        <h3 id="key-title">Use your own Groq key?</h3>
        <p className="key-lede">
          captionIT's edits and emotion labels run on Groq. Your own key is free and keeps you clear of the shared
          rate limit.
        </p>

        <ol className="key-steps">
          <li>
            Open{" "}
            <a href={GROQ_KEYS_URL} target="_blank" rel="noreferrer">
              console.groq.com/keys
            </a>{" "}
            and sign in (Google or email, no card needed).
          </li>
          <li>
            Click <b>Create API Key</b>, give it any name, and copy the key (it starts with <code>gsk_</code>).
          </li>
          <li>Paste it below. It's saved in this browser and used only for this reel's edits.</li>
        </ol>

        <input
          className="key-input"
          type="password"
          autoComplete="off"
          spellCheck={false}
          placeholder="gsk_…"
          value={key}
          onChange={(e) => setKey(e.target.value)}
          disabled={checking}
          autoFocus
        />
        {error && <p className="key-error">{error}</p>}

        <div className="key-actions">
          <button type="submit" className="btn primary" disabled={checking}>
            {checking ? "Checking key…" : "Use my key"}
          </button>
          <button type="button" className="btn ghost" disabled={checking} onClick={() => onChoose(null)}>
            Use default key
          </button>
        </div>
        <p className="key-note">The default key is shared by everyone, so edits may hit rate limits.</p>
      </form>
    </div>
  );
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
