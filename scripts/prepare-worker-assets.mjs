import { cp, rm, writeFile } from "node:fs/promises";
import { relative, resolve, sep } from "node:path";

const source = resolve("out");
const destination = resolve("worker/public");
await rm(destination, { recursive: true, force: true });
await cp(source, destination, {
  recursive: true,
  filter(path) {
    const key = relative(source, path).split(sep).join("/");
    if (key.startsWith(".well-known/agent-skills/")) return true;
    return key !== "data" && !key.startsWith("data/") && !key.endsWith(".md") && key !== "llms.txt";
  },
});
await writeFile(
  resolve(destination, "_headers"),
  `/*\n  X-Robots-Tag: noindex\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: strict-origin-when-cross-origin\n/_next/static/*\n  Cache-Control: public, max-age=31536000, immutable\n`,
);
