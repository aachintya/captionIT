// A media server for the renderer only, inside the worker process.
//
// The renderer's headless browser loads the uploaded video over HTTP. It can't log in to the demo
// (see routes/auth.ts), so instead of the public API it reads the same files from this server,
// which listens on 127.0.0.1 only and so can't be reached from outside the host.
import type { AddressInfo } from "node:net";
import express from "express";
import { MEDIA_DIR } from "../env";

let origin: Promise<string> | null = null;

/** e.g. "http://127.0.0.1:53121". Starts the server the first time it's needed. */
export function mediaOrigin(): Promise<string> {
  origin ??= new Promise((resolve, reject) => {
    const app = express();
    app.use("/media", express.static(MEDIA_DIR, { fallthrough: false }));
    const server = app.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as AddressInfo;
      resolve(`http://127.0.0.1:${port}`);
    });
    server.on("error", (e) => {
      origin = null;
      reject(e);
    });
  });
  return origin;
}
