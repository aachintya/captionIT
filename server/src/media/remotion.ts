// MP4 export with Remotion, using the same <CaptionedVideo> component as the editor preview.
import os from "node:os";
import path from "node:path";
import { bundle } from "@remotion/bundler";
import { renderMedia, selectComposition } from "@remotion/renderer";
import type { CaptionDoc } from "@captionit/shared";
import { ROOT } from "../env";
import { mediaOrigin } from "./mediaServer";

const ENTRY_POINT = path.join(ROOT, "shared/src/remotion/index.ts");
const COMPOSITION_ID = "Captioned";

let bundlePromise: Promise<string> | null = null;

/** Bundling the composition takes a while, so it is done once per worker start and reused. */
export function getBundle(): Promise<string> {
  bundlePromise ??= bundle({ entryPoint: ENTRY_POINT }).catch((e) => {
    bundlePromise = null; // try again next time
    throw e;
  });
  return bundlePromise;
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
  return Math.max(1, Math.round(TARGET_SHORT_SIDE / shortSide));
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
