import { addTiming, type Job } from "../db";

export function log(job: Job, message: string) {
  console.log(`[${job.type} ${job.project_id}] ${message}`);
}

/** Runs `work` and saves how long it took under `key` in the project's timings (even if it fails). */
export async function timed<T>(projectId: string, key: string, work: () => Promise<T>): Promise<T> {
  const started = performance.now();
  try {
    return await work();
  } finally {
    addTiming(projectId, key, performance.now() - started);
  }
}
