import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { v2 as cloudinary } from "cloudinary";
import { config as loadDotenv } from "dotenv";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
loadDotenv({ path: path.resolve(__dirname, "../../.env") });
loadDotenv({ path: path.resolve(__dirname, "../../../../.env") });

const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
const apiKey = process.env.CLOUDINARY_API_KEY;
const apiSecret = process.env.CLOUDINARY_API_SECRET;
const folderRoot = process.env.CLOUDINARY_FOLDER || "bijou-caffe";

if (!cloudName || !apiKey || !apiSecret) {
  console.error("Missing CLOUDINARY_CLOUD_NAME / CLOUDINARY_API_KEY / CLOUDINARY_API_SECRET");
  process.exit(1);
}

cloudinary.config({ cloud_name: cloudName, api_key: apiKey, api_secret: apiSecret, secure: true });

const IMAGE_EXT = new Set([".jpg", ".jpeg", ".png", ".webp", ".gif"]);
const VIDEO_EXT = new Set([".mp4", ".webm", ".mov"]);

function kindFor(file: string) {
  const ext = path.extname(file).toLowerCase();
  if (IMAGE_EXT.has(ext)) return "image" as const;
  if (VIDEO_EXT.has(ext)) return "video" as const;
  return null;
}

async function walk(dir: string): Promise<string[]> {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const out: string[] = [];
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...(await walk(full)));
    else out.push(full);
  }
  return out;
}

async function main() {
  const mediaDir = path.resolve(__dirname, "../../../../apps/web/public/media");
  const exists = await fs.stat(mediaDir).then(() => true).catch(() => false);
  if (!exists) {
    console.error("Media directory not found:", mediaDir);
    process.exit(1);
  }

  const files = (await walk(mediaDir)).filter((f) => kindFor(f));
  const mapping: Record<string, string> = {};

  for (const file of files) {
    const rel = path.relative(path.resolve(mediaDir, ".."), file).replace(/\\/g, "/"); // media/...
    const webPath = "/" + rel;
    const kind = kindFor(file)!;
    const base = path.basename(file, path.extname(file)).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80) || "asset";
    const folder = `${folderRoot}/site-media`;
    const data = await fs.readFile(file);
    const dataUri = `data:${kind === "image" ? (path.extname(file).toLowerCase() === ".png" ? "image/png" : path.extname(file).toLowerCase() === ".webp" ? "image/webp" : path.extname(file).toLowerCase() === ".gif" ? "image/gif" : "image/jpeg") : (path.extname(file).toLowerCase() === ".webm" ? "video/webm" : path.extname(file).toLowerCase() === ".mov" ? "video/quicktime" : "video/mp4")};base64,${data.toString("base64")}`;

    console.log(`Uploading ${webPath} ...`);
    const res = await cloudinary.uploader.upload(dataUri, {
      folder,
      public_id: base,
      resource_type: kind === "video" ? "video" : "image",
      overwrite: true,
      use_filename: false,
      unique_filename: false,
    });
    mapping[webPath] = res.secure_url || res.url;
    console.log(`  -> ${mapping[webPath]}`);
  }

  const out = path.resolve(__dirname, "../../../../tmp/cloudinary-media-map.json");
  await fs.mkdir(path.dirname(out), { recursive: true });
  await fs.writeFile(out, JSON.stringify(mapping, null, 2));
  console.log(`\nWrote mapping: ${out} (${Object.keys(mapping).length} files)`);
}

main().catch((e) => { console.error(e); process.exit(1); });
