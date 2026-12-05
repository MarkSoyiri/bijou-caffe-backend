import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { getEnv } from "../../config/env.js";
import { badRequest } from "../../utils/errors.js";

const IMAGE_MIME = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
const VIDEO_MIME = new Set(["video/mp4", "video/webm", "video/quicktime"]);
const IMAGE_EXT = new Set([".jpg", ".jpeg", ".png", ".webp", ".gif"]);
const VIDEO_EXT = new Set([".mp4", ".webm", ".mov"]);

export type MediaKind = "image" | "video";

export interface StoredMedia {
  url: string;
  path: string;
  filename: string;
  mimeType: string;
  size: number;
  kind: MediaKind;
}

function resolveUploadDir() {
  const env = getEnv();
  if (path.isAbsolute(env.MEDIA_LOCAL_DIR)) return env.MEDIA_LOCAL_DIR;
  // Vercel/serverless runtimes have a read-only project filesystem; /tmp is writable.
  if (process.env.VERCEL) return path.join("/tmp", env.MEDIA_LOCAL_DIR);
  return path.resolve(process.cwd(), env.MEDIA_LOCAL_DIR);
}

function extFromName(name: string) {
  return path.extname(name || "").toLowerCase();
}

export function detectKind(mimeType: string, filename: string): MediaKind | null {
  const ext = extFromName(filename);
  if (IMAGE_MIME.has(mimeType) && IMAGE_EXT.has(ext)) return "image";
  if (VIDEO_MIME.has(mimeType) && VIDEO_EXT.has(ext)) return "video";
  return null;
}

export function validateUpload(file: { mimetype: string; originalname: string; size: number }) {
  const env = getEnv();
  const kind = detectKind(file.mimetype, file.originalname);
  if (!kind) {
    throw badRequest("Unsupported file type. Allowed images: jpg, png, webp, gif. Allowed videos: mp4, webm, mov.");
  }
  const maxMb = kind === "image" ? env.MEDIA_MAX_IMAGE_MB : env.MEDIA_MAX_VIDEO_MB;
  const maxBytes = maxMb * 1024 * 1024;
  if (file.size > maxBytes) {
    throw badRequest(`${kind === "image" ? "Image" : "Video"} exceeds maximum size of ${maxMb}MB`);
  }
  return { kind, maxBytes };
}

export async function storeLocalFile(file: { buffer: Buffer; mimetype: string; originalname: string; size: number }, reqBaseUrl?: string): Promise<StoredMedia> {
  const env = getEnv();
  const { kind } = validateUpload(file);
  const dir = resolveUploadDir();
  await fs.mkdir(dir, { recursive: true });
  const ext = extFromName(file.originalname);
  const filename = `${Date.now()}-${crypto.randomBytes(8).toString("hex")}${ext}`;
  const fullPath = path.join(dir, filename);
  await fs.writeFile(fullPath, file.buffer);

  const base = (env.MEDIA_PUBLIC_BASE_URL || reqBaseUrl || "").replace(/\/$/, "");
  const url = base ? `${base}/uploads/${filename}` : `/uploads/${filename}`;
  return { url, path: fullPath, filename, mimeType: file.mimetype, size: file.size, kind };
}

export function getUploadDir() {
  return resolveUploadDir();
}
