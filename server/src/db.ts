// SQLite (built into Node 22) shared by the API and the worker processes.
// WAL mode + a busy timeout lets both write safely; doc changes go through patchDoc's transaction.
import { DatabaseSync } from "node:sqlite";
import { applyPatch, type ApplyResult, type CaptionDoc, type Op } from "@captionit/shared";
import { DB_FILE } from "./env";

export const db = new DatabaseSync(DB_FILE);
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA busy_timeout = 5000;

  CREATE TABLE IF NOT EXISTS projects (
    id              TEXT PRIMARY KEY,
    created_at      INTEGER NOT NULL,
    status          TEXT NOT NULL,          -- analyzing | ready | failed
    error           TEXT,
    original_file   TEXT NOT NULL,
    doc             TEXT NOT NULL,          -- CaptionDoc JSON
    timings         TEXT NOT NULL DEFAULT '{}',
    export_status   TEXT,                   -- queued | rendering | done | failed
    export_progress REAL,
    export_file     TEXT,
    export_version  INTEGER,
    export_error    TEXT
  );

  CREATE TABLE IF NOT EXISTS jobs (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id  TEXT NOT NULL,
    type        TEXT NOT NULL,              -- analyze | render
    status      TEXT NOT NULL,              -- queued | running | done | failed
    error       TEXT,
    created_at  INTEGER NOT NULL,
    started_at  INTEGER,
    finished_at INTEGER
  );

  CREATE TABLE IF NOT EXISTS edits (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id  TEXT NOT NULL,
    command     TEXT NOT NULL,
    source      TEXT NOT NULL,              -- typed | voice | ui
    result      TEXT NOT NULL,              -- JSON: { reply, ops, question?, options? }
    ms          INTEGER,
    created_at  INTEGER NOT NULL
  );
`);

// Added later: the creator's own Groq key (null = the server's shared key). Never sent to the browser.
const projectColumns = db.prepare(`PRAGMA table_info(projects)`).all() as { name: string }[];
if (!projectColumns.some((c) => c.name === "groq_key")) db.exec(`ALTER TABLE projects ADD COLUMN groq_key TEXT`);

export interface ProjectRow {
  id: string;
  created_at: number;
  status: "analyzing" | "ready" | "failed";
  error: string | null;
  original_file: string;
  doc: CaptionDoc;
  timings: Record<string, number>;
  export_status: string | null;
  export_progress: number | null;
  export_file: string | null;
  export_version: number | null;
  export_error: string | null;
  groq_key: string | null;
}

export function createProject(id: string, originalFile: string, doc: CaptionDoc, groqKey: string | null) {
  db.prepare(
    `INSERT INTO projects (id, created_at, status, original_file, doc, groq_key) VALUES (?, ?, 'analyzing', ?, ?, ?)`,
  ).run(id, Date.now(), originalFile, JSON.stringify(doc), groqKey);
}

export function getProject(id: string): ProjectRow | undefined {
  const row = db.prepare(`SELECT * FROM projects WHERE id = ?`).get(id) as Record<string, any> | undefined;
  if (!row) return undefined;
  return { ...row, doc: JSON.parse(row.doc), timings: JSON.parse(row.timings) } as ProjectRow;
}

// ---------- Changing the doc ----------
// The API and the worker both write the doc, so every change reads the latest saved
// version and writes it back inside one transaction.

function inTransaction<T>(work: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = work();
    db.exec("COMMIT");
    return result;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

function readDoc(id: string): CaptionDoc {
  const row = db.prepare(`SELECT doc FROM projects WHERE id = ?`).get(id) as { doc: string } | undefined;
  if (!row) throw new Error(`no project ${id}`);
  return JSON.parse(row.doc);
}

function writeDoc(id: string, doc: CaptionDoc) {
  db.prepare(`UPDATE projects SET doc = ? WHERE id = ?`).run(JSON.stringify(doc), id);
}

/** Applies ops to the latest saved doc. Safe to call from the API and the worker at once. */
export function patchDoc(id: string, ops: Op[]): ApplyResult {
  return inTransaction(() => {
    const result = applyPatch(readDoc(id), ops);
    if (result.changed) writeDoc(id, result.doc);
    return result;
  });
}

/** Replaces the video metadata, which nobody edits (so it isn't a patch op). */
export function setVideo(id: string, video: CaptionDoc["video"]) {
  inTransaction(() => {
    const doc = readDoc(id);
    doc.video = video;
    doc.version += 1;
    writeDoc(id, doc);
  });
}

// ---------- Status, timings, export ----------

export function setStatus(id: string, status: ProjectRow["status"], error: string | null = null) {
  db.prepare(`UPDATE projects SET status = ?, error = ? WHERE id = ?`).run(status, error, id);
}

/** Saves one timing (in ms) in the project's timings JSON, e.g. "transcribe" or "render". */
export function addTiming(id: string, key: string, ms: number) {
  db.prepare(`UPDATE projects SET timings = json_set(timings, '$.' || ?, ?) WHERE id = ?`)
    .run(key, Math.round(ms), id);
}

type ExportFields = Pick<
  ProjectRow,
  "export_status" | "export_progress" | "export_file" | "export_version" | "export_error"
>;

/** Updates only the export fields given. */
export function setExport(id: string, fields: Partial<ExportFields>) {
  const columns = Object.keys(fields) as (keyof ExportFields)[];
  if (columns.length === 0) return;

  const assignments = columns.map((column) => `${column} = ?`).join(", ");
  const values = columns.map((column) => fields[column] ?? null);
  db.prepare(`UPDATE projects SET ${assignments} WHERE id = ?`).run(...values, id);
}

// ---------- Jobs ----------

export type JobType = "analyze" | "render";
export interface Job {
  id: number;
  project_id: string;
  type: JobType;
}

export function enqueue(projectId: string, type: JobType) {
  db.prepare(`INSERT INTO jobs (project_id, type, status, created_at) VALUES (?, ?, 'queued', ?)`)
    .run(projectId, type, Date.now());
}

/** Takes the oldest queued job, or returns undefined. Atomic, so two workers never take the same job. */
export function claimJob(): Job | undefined {
  return db
    .prepare(
      `UPDATE jobs SET status = 'running', started_at = ?
       WHERE id = (SELECT id FROM jobs WHERE status = 'queued' ORDER BY id LIMIT 1)
       RETURNING id, project_id, type`,
    )
    .get(Date.now()) as Job | undefined;
}

export function finishJob(id: number, error?: string) {
  const status = error ? "failed" : "done";
  db.prepare(`UPDATE jobs SET status = ?, error = ?, finished_at = ? WHERE id = ?`)
    .run(status, error ?? null, Date.now(), id);
}

/** Jobs left 'running' by a worker that crashed go back in the queue on startup. */
export function requeueStuckJobs() {
  db.prepare(`UPDATE jobs SET status = 'queued', started_at = NULL WHERE status = 'running'`).run();
}

// ---------- Edit history (shown in the editor's chat panel) ----------

export function addEdit(projectId: string, command: string, source: string, result: unknown, ms: number) {
  db.prepare(
    `INSERT INTO edits (project_id, command, source, result, ms, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(projectId, command, source, JSON.stringify(result), ms, Date.now());
}

export function listEdits(projectId: string) {
  const rows = db
    .prepare(`SELECT command, source, result, ms, created_at FROM edits WHERE project_id = ? ORDER BY id`)
    .all(projectId) as Record<string, any>[];
  return rows.map((row) => ({ ...row, result: JSON.parse(row.result) }));
}
