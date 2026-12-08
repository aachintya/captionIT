// HTTP API: upload, read the doc, run edit commands (typed or spoken), export.
// Heavy work (transcription, analysis, rendering) is queued for the worker process (worker.ts).
//
//   routes/projects.ts  POST /api/projects, GET /api/projects/:id(/edits)
//   routes/commands.ts  POST /:id/command, POST /:id/voice, PATCH /:id/doc
//   routes/exports.ts   POST /:id/export, GET /:id/download
import fs from "node:fs";
import path from "node:path";
import express from "express";
import { DEMO_PASSWORD, DEMO_USER, MEDIA_DIR, PORT, ROOT } from "./env";
import { demoLogin } from "./routes/auth";
import { commandRoutes } from "./routes/commands";
import { exportRoutes } from "./routes/exports";
import { errorHandler } from "./routes/http";
import { projectRoutes } from "./routes/projects";

const app = express();

// For the host's health check; says nothing about the app's data.
app.get("/healthz", (_req, res) => res.send("ok"));

app.use(demoLogin(DEMO_USER, DEMO_PASSWORD));
app.use(express.json({ limit: "1mb" }));

app.use("/api/projects", projectRoutes, commandRoutes, exportRoutes);

// Uploaded and converted videos, loaded by the preview player and the renderer.
app.use("/media", express.static(MEDIA_DIR, { fallthrough: false }));

// In production the API also serves the built editor.
const webDist = path.join(ROOT, "web/dist");
if (fs.existsSync(webDist)) {
  app.use(express.static(webDist));
  app.get(/^\/(?!api|media).*/, (_req, res) => res.sendFile(path.join(webDist, "index.html")));
}

app.use(errorHandler);

app.listen(PORT, () => {
  console.log(`api on http://localhost:${PORT}${DEMO_PASSWORD ? " (demo login required)" : ""}`);
});
