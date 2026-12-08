import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

// API keys live in the project root .env (never committed).
const envFile = path.join(ROOT, ".env");
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);

// Hosts usually set PORT; API_PORT is the local default.
export const PORT = Number(process.env.PORT ?? process.env.API_PORT ?? 8787);

/** When set, the app asks for this login (see routes/auth.ts). Leave unset locally. */
export const DEMO_USER = process.env.DEMO_USER ?? "demo";
export const DEMO_PASSWORD = process.env.DEMO_PASSWORD || undefined;

export const DATA_DIR = path.resolve(ROOT, process.env.DATA_DIR ?? "data");
export const MEDIA_DIR = path.join(DATA_DIR, "media");
export const DB_FILE = path.join(DATA_DIR, "captionit.db");
fs.mkdirSync(MEDIA_DIR, { recursive: true });

export const PYTHON = process.env.PYTHON ?? path.join(ROOT, "python/.venv/bin/python");
export const PROSODY_SCRIPT = path.join(ROOT, "python/prosody.py");

export const GROQ_MODEL = process.env.GROQ_MODEL ?? "openai/gpt-oss-120b";

export function requireKey(name: "SARVAM_API_KEY" | "GROQ_API_KEY"): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} is not set in .env`);
  return v;
}

export function projectDir(id: string) {
  const dir = path.join(MEDIA_DIR, id);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}
