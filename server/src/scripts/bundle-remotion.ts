// Bundles the caption composition ahead of time, for the container image (see Dockerfile).
//   npx tsx src/scripts/bundle-remotion.ts <out dir>
import path from "node:path";
import { makeBundle } from "../media/remotion";

const outDir = path.resolve(process.argv[2] ?? "remotion-bundle");
await makeBundle(outDir);
console.log(`remotion bundle written to ${outDir}`);
