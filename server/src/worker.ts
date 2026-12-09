// Background worker: takes jobs from the SQLite queue and runs them, a few at a time.
//   analyze (jobs/analyze.ts): video -> transcript -> emphasis -> emotion
//   render  (jobs/render.ts):  CaptionDoc -> MP4
import { withGroqKey } from "./ai/groq";
import { claimJob, finishJob, getProject, requeueStuckJobs, type Job } from "./db";
import { analyze, markAnalyzeFailed } from "./jobs/analyze";
import { log } from "./jobs/log";
import { markRenderFailed, render } from "./jobs/render";
import { getBundle } from "./media/remotion";

const MAX_CONCURRENT = 2;
const POLL_MS = 400;

const handlers = {
  analyze: { run: analyze, onFail: markAnalyzeFailed },
  render: { run: render, onFail: markRenderFailed },
};

let running = 0;

async function runJob(job: Job) {
  const handler = handlers[job.type];
  running++;
  log(job, "started");
  try {
    // The emotion stage calls Groq with the creator's own key, if they gave one.
    await withGroqKey(getProject(job.project_id)?.groq_key, () => handler.run(job));
    finishJob(job.id);
  } catch (e) {
    const message = (e as Error).message;
    log(job, `failed: ${message}`);
    finishJob(job.id, message);
    handler.onFail(job, message);
  } finally {
    running--;
  }
}

async function main() {
  requeueStuckJobs();
  console.log("worker ready");

  // Bundle the Remotion composition in the background so the first export starts faster.
  getBundle().then(
    () => console.log("remotion bundle ready"),
    (e) => console.error("remotion bundle failed:", e.message),
  );

  for (;;) {
    const job = running < MAX_CONCURRENT ? claimJob() : undefined;
    if (job) {
      void runJob(job); // don't wait: start the next job straight away if there's room
      continue;
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
}

main();
