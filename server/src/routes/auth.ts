// Restricts the whole app to people with the demo login, when DEMO_PASSWORD is set.
// Uses the browser's built-in login prompt (HTTP Basic auth), so it needs HTTPS in front of it.
// Without DEMO_PASSWORD (local development) everything is open.
import { timingSafeEqual } from "node:crypto";
import type { RequestHandler } from "express";

export function demoLogin(user: string, password: string | undefined): RequestHandler {
  if (!password) return (_req, _res, next) => next();
  const expected = Buffer.from(`${user}:${password}`);

  return (req, res, next) => {
    const [scheme, encoded] = (req.headers.authorization ?? "").split(" ");
    const given = scheme === "Basic" && encoded ? Buffer.from(encoded, "base64") : Buffer.alloc(0);
    // Same length first: timingSafeEqual throws on different lengths.
    if (given.length === expected.length && timingSafeEqual(given, expected)) return next();

    res.set("WWW-Authenticate", 'Basic realm="captionIT demo", charset="UTF-8"');
    res.status(401).send("Login required");
  };
}
