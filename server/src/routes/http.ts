// Small helpers shared by the route files.
import type { NextFunction, Request, Response } from "express";
import { getProject, type ProjectRow } from "../db";

/** Thrown from a route to send that status and message (Express 5 passes thrown errors to errorHandler). */
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export function requireProject(req: Request): ProjectRow {
  const project = getProject(String(req.params.id));
  if (!project) throw new HttpError(404, "Not found");
  return project;
}

/** Editing and exporting need the transcript (and the video for export). */
export function requireCaptions(project: ProjectRow): void {
  if (project.doc.lines.length === 0) throw new HttpError(409, "Captions aren't ready yet.");
}

export function errorHandler(err: any, _req: Request, res: Response, _next: NextFunction) {
  console.error(err);
  res.status(err.status ?? 500).json({ error: err.message ?? "Server error" });
}
