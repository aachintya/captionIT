// Calls to the captionIT API (proxied to the Node server by Vite in development).
import type { CaptionDoc, Op } from "@captionit/shared";

// ---------- Response types ----------

export interface ExportState {
  status: "queued" | "rendering" | "done" | "failed" | null;
  progress: number | null; // 0..1
  version: number | null; // doc version the export was made from
  error: string | null;
  url: string | null; // download link once done
}

export interface Project {
  id: string;
  status: "analyzing" | "ready" | "failed";
  error: string | null;
  doc: CaptionDoc;
  timings: Record<string, number>; // ms per pipeline step, e.g. captionsVisible, render
  export: ExportState;
}

export interface CommandResult {
  heard?: string; // voice commands: what Sarvam heard
  reply: string;
  question?: string; // set when the agent needs the creator to choose
  options?: string[];
  /** Multi-edit commands: the edits held until the question is answered (saved together with it). */
  waiting?: string[];
  skipped?: string[]; // changes not applied because the user had set those values
  ms?: number;
  sttMs?: number;
  doc?: CaptionDoc;
  error?: string;
}

/** Earlier turns sent with a command, e.g. the agent's question and the command that caused it. */
export type History = { role: "user" | "assistant"; content: string }[];

// ---------- Helpers ----------

/** Parses a JSON response, turning error statuses into an Error with the server's message. */
async function readJson<T>(resp: Response): Promise<T> {
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(data.error ?? `HTTP ${resp.status}`);
  return data as T;
}

function postJson<T>(url: string, body: unknown, method = "POST"): Promise<T> {
  return fetch(url, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  }).then((resp) => readJson<T>(resp));
}

// ---------- Endpoints ----------

/** Uploads with XMLHttpRequest rather than fetch, because fetch can't report upload progress. */
/** groqKey: the creator's own key, or null for the server's shared one. */
export function uploadVideo(
  file: File,
  groqKey: string | null,
  onProgress: (fraction: number) => void,
): Promise<{ id: string }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/projects");

    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total);
    };
    xhr.onload = () => {
      const data = JSON.parse(xhr.responseText || "{}");
      if (xhr.status < 300) resolve(data);
      else reject(new Error(data.error ?? `HTTP ${xhr.status}`));
    };
    xhr.onerror = () => reject(new Error("Upload failed"));

    const form = new FormData();
    if (groqKey) form.append("groqKey", groqKey); // before the file, so the server has it when the file arrives
    form.append("video", file);
    xhr.send(form);
  });
}

/** Checks a Groq key works (a free call on the server). Throws with the reason if it doesn't. */
export function checkGroqKey(key: string) {
  return postJson<{ ok: true }>("/api/projects/groq-key/check", { key });
}

export function getProject(id: string): Promise<Project> {
  return fetch(`/api/projects/${id}`).then((resp) => readJson<Project>(resp));
}

export function sendCommand(id: string, command: string, history: History, currentLineId?: string) {
  return postJson<CommandResult>(`/api/projects/${id}/command`, { command, history, currentLineId });
}

export function sendVoice(id: string, audio: Blob, history: History, currentLineId?: string) {
  const form = new FormData();
  form.append("audio", audio, "command.webm");
  form.append("history", JSON.stringify(history));
  if (currentLineId) form.append("currentLineId", currentLineId);

  return fetch(`/api/projects/${id}/voice`, { method: "POST", body: form }).then((resp) =>
    readJson<CommandResult>(resp),
  );
}

/** The question a multi-edit command is waiting on ({} if none): shown again after a reload. */
export function getOpenQuestion(id: string) {
  return fetch(`/api/projects/${id}/question`).then((resp) => readJson<CommandResult>(resp));
}

export function cancelQuestion(id: string) {
  return fetch(`/api/projects/${id}/question`, { method: "DELETE" }).then((resp) => readJson<CommandResult>(resp));
}

export function patchDoc(id: string, ops: Op[]) {
  return postJson<{ doc: CaptionDoc; skipped: string[] }>(`/api/projects/${id}/doc`, { ops }, "PATCH");
}

/** Saves ops while the page is closing: the browser finishes the request after the page is gone. */
export function patchDocOnLeave(id: string, ops: Op[]) {
  void fetch(`/api/projects/${id}/doc`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ops }),
    keepalive: true,
  });
}

export function startExport(id: string) {
  return fetch(`/api/projects/${id}/export`, { method: "POST" }).then((resp) => readJson<{ ok: true }>(resp));
}
