import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { v2 as cloudinary } from "cloudinary";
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
  provider: "local" | "cloudinary";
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

function getCloudinary() {
  const env = getEnv();
  if (!env.CLOUDINARY_CLOUD_NAME || !env.CLOUDINARY_API_KEY || !env.CLOUDINARY_API_SECRET) {
    throw badRequest("Cloudinary is not configured. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET.");
  }
  cloudinary.config({
    cloud_name: env.CLOUDINARY_CLOUD_NAME,
    api_key: env.CLOUDINARY_API_KEY,
    api_secret: env.CLOUDINARY_API_SECRET,
    secure: true,
  });
  return cloudinary;
}

async function storeCloudinaryFile(
  file: { buffer: Buffer; mimetype: string; originalname: string; size: number },
  kind: MediaKind,
): Promise<StoredMedia> {
  const env = getEnv();
  const cld = getCloudinary();
  const ext = extFromName(file.originalname).replace(/^\./, "") || (kind === "image" ? "jpg" : "mp4");
  const publicId = `${Date.now()}-${crypto.randomBytes(8).toString("hex")}`;
  const folder = [env.CLOUDINARY_FOLDER, kind === "image" ? "images" : "videos"].filter(Boolean).join("/");
  const dataUri = `data:${file.mimetype};base64,${file.buffer.toString("base64")}`;

  const result = await cld.uploader.upload(dataUri, {
    folder,
    public_id: publicId,
    resource_type: kind === "video" ? "video" : "image",
    overwrite: false,
    format: ext,
  });

  return {
    url: result.secure_url || result.url,
    path: result.public_id,
    filename: `${publicId}.${ext}`,
    mimeType: file.mimetype,
    size: file.size,
    kind,
    provider: "cloudinary",
  };
}

async function storeLocalFile(
  file: { buffer: Buffer; mimetype: string; originalname: string; size: number },
  kind: MediaKind,
  reqBaseUrl?: string,
): Promise<StoredMedia> {
  const env = getEnv();
  const dir = resolveUploadDir();
  await fs.mkdir(dir, { recursive: true });
  const ext = extFromName(file.originalname);
  const filename = `${Date.now()}-${crypto.randomBytes(8).toString("hex")}${ext}`;
  const fullPath = path.join(dir, filename);
  await fs.writeFile(fullPath, file.buffer);

  const base = (env.MEDIA_PUBLIC_BASE_URL || reqBaseUrl || "").replace(/\/$/, "");
  const url = base ? `${base}/uploads/${filename}` : `/uploads/${filename}`;
  return { url, path: fullPath, filename, mimeType: file.mimetype, size: file.size, kind, provider: "local" };
}

export async function storeMediaFile(
  file: { buffer: Buffer; mimetype: string; originalname: string; size: number },
  reqBaseUrl?: string,
): Promise<StoredMedia> {
  const env = getEnv();
  const { kind } = validateUpload(file);
  if (env.MEDIA_STORAGE_PROVIDER === "cloudinary") {
    return storeCloudinaryFile(file, kind);
  }
  return storeLocalFile(file, kind, reqBaseUrl);
}

// Backward-compatible export name used by existing controller.
export async function storeLocalFileLegacy(
  file: { buffer: Buffer; mimetype: string; originalname: string; size: number },
  reqBaseUrl?: string,
): Promise<StoredMedia> {
  return storeMediaFile(file, reqBaseUrl);
}

export function getUploadDir() {
  return resolveUploadDir();
}

// Backward-compatible alias
export { storeMediaFile as storeLocalFile };

