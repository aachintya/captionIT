// MP4 export with Remotion, using the same <CaptionedVideo> component as the editor preview.
import os from "node:os";
import path from "node:path";
import { renderMedia, selectComposition } from "@remotion/renderer";
import type { CaptionDoc } from "@captionit/shared";
import { ROOT } from "../env";
import { mediaOrigin } from "./mediaServer";

const ENTRY_POINT = path.join(ROOT, "shared/src/remotion/index.ts");
const COMPOSITION_ID = "Captioned";

let bundlePromise: Promise<string> | null = null;

/**
 * Bundling the composition takes a while and about 700 MB of memory, so it is done once and reused.
 * In the container image it is done at build time (scripts/bundle-remotion.ts) and REMOTION_BUNDLE
 * points at the result, so the worker never loads webpack. Locally it is done once per worker start.
 */
export function getBundle(): Promise<string> {
  const prebuilt = process.env.REMOTION_BUNDLE;
  if (prebuilt) return Promise.resolve(path.resolve(prebuilt));
  bundlePromise ??= makeBundle().catch((e) => {
    bundlePromise = null; // try again next time
    throw e;
  });
  return bundlePromise;
}

export async function makeBundle(outDir?: string): Promise<string> {
  const { bundle } = await import("@remotion/bundler");
  return bundle({ entryPoint: ENTRY_POINT, outDir });
}

export async function renderDoc(doc: CaptionDoc, outFile: string, onProgress: (fraction: number) => void) {
  const serveUrl = await getBundle();

  // The renderer's headless browser needs an absolute URL for the video (see mediaServer.ts).
  const src = doc.video.src.startsWith("http") ? doc.video.src : (await mediaOrigin()) + doc.video.src;
  const inputProps = { doc: { ...doc, video: { ...doc.video, src } } };
  const composition = await selectComposition({ serveUrl, id: COMPOSITION_ID, inputProps });

  await renderMedia({
    composition,
    serveUrl,
    inputProps,
    outputLocation: outFile,
    codec: "h264",
    audioCodec: "aac",
    scale: renderScale(doc.video),
    crf: 20,
    // Speed: the export is most of the upload-to-MP4 time. Use every core, and a faster
    // x264 preset (slightly bigger file, same visual quality at this CRF).
    x264Preset: "veryfast",
    concurrency: Number(process.env.RENDER_CONCURRENCY) || os.cpus().length,
    // Remotion sizes its video frame cache from the machine's memory. In a container that can be
    // the host's memory, not the container's limit, and the compositor gets killed; so on a small
    // host set RENDER_CACHE_MB (the Dockerfile does).
    offthreadVideoCacheSizeInBytes: Number(process.env.RENDER_CACHE_MB) * 1024 * 1024 || null,
    offthreadVideoThreads: process.env.RENDER_CACHE_MB ? 1 : undefined,
    // x264 starts one thread per core it can see. On a shared host that's every host core (48 on
    // Railway), each with its own frame buffers, which runs a small container out of memory.
    ffmpegOverride: ({ args }) => withEncoderThreads(args, Number(process.env.RENDER_ENCODER_THREADS)),
    onProgress: throttle(onProgress),
  });
}

/**
 * Small sources (e.g. 480p reels) render at about 1080 px on the short side, so caption text is drawn
 * sharp rather than upscaled with the video. A whole-number factor keeps the output size whole and even,
 * which the encoder requires (480x854 x 2 = 960x1708).
 */
const TARGET_SHORT_SIDE = 1080;
export function renderScale(video: CaptionDoc["video"]): number {
  const shortSide = Math.min(video.width, video.height);
  const scale = Math.max(1, Math.round(TARGET_SHORT_SIDE / shortSide));
  // Each extra step of scale is 4x the pixels per frame for the headless browser to hold; a small
  // host (512 MB) crashes at 2x, so it caps this with RENDER_MAX_SCALE=1.
  const max = Number(process.env.RENDER_MAX_SCALE) || Infinity;
  return Math.min(scale, max);
}

/** Adds "-threads n" just before the output file (the last argument), when n is set. */
function withEncoderThreads(args: string[], threads: number): string[] {
  if (!threads) return args;
  return [...args.slice(0, -1), "-threads", String(threads), args[args.length - 1]];
}

/** Reports progress only every 2% (and at 100%), so we don't write to the database every frame. */
function throttle(onProgress: (fraction: number) => void) {
  let lastReported = 0;
  return ({ progress }: { progress: number }) => {
    if (progress - lastReported >= 0.02 || progress === 1) {
      lastReported = progress;
      onProgress(progress);
    }
  };
}
