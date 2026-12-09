import { cp, mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const apiRoot = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const sharedRoot = path.join(apiRoot, "packages", "shared");
const sharedDist = path.join(sharedRoot, "dist");
const sharedPackage = path.join(apiRoot, "node_modules", "@bijou", "shared");

await rm(sharedPackage, { recursive: true, force: true });
await mkdir(sharedPackage, { recursive: true });
await cp(path.join(sharedRoot, "package.json"), path.join(sharedPackage, "package.json"));
await cp(sharedDist, path.join(sharedPackage, "dist"), { recursive: true });
