import { config as loadDotenv } from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Load repo-root .env first, then apps/api/.env if present.
loadDotenv({ path: path.resolve(__dirname, "../../../../.env") });
loadDotenv({ path: path.resolve(__dirname, "../../.env") });

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  API_PORT: z.coerce.number().int().positive().default(4000),
  API_HOST: z.string().default("0.0.0.0"),
  MONGODB_URI: z.string().min(1, "MONGODB_URI is required"),
  CORS_ORIGINS: z.string().default("http://localhost:3000"),
  SESSION_SECRET: z.string().min(32, "SESSION_SECRET must be at least 32 characters"),
  SESSION_COOKIE_NAME: z.string().min(1).default("bijou.sid"),
  SESSION_TTL_DAYS: z.coerce.number().int().positive().max(30).default(7),
  COOKIE_SECURE: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => {
      if (v === "true") return true;
      if (v === "false") return false;
      return process.env.NODE_ENV === "production";
    }),
  COOKIE_SAMESITE: z.enum(["lax", "strict", "none"]).default("lax"),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(900000),
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(200),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(20),
  PAYSTACK_SECRET_KEY: z.string().optional().default(""),
  PAYSTACK_PUBLIC_KEY: z.string().optional().default(""),
  PAYSTACK_BASE_URL: z.string().url().default("https://api.paystack.co"),
  APP_BASE_URL: z.string().url().optional().default("http://localhost:3000"),
  GOOGLE_CLIENT_ID: z.string().optional().default(""),
  MEDIA_STORAGE_PROVIDER: z.enum(["local", "cloudinary"]).default("local"),
  MEDIA_LOCAL_DIR: z.string().default("uploads"),
  MEDIA_PUBLIC_BASE_URL: z.string().optional().default(""),
  MEDIA_MAX_IMAGE_MB: z.coerce.number().int().positive().default(5),
  MEDIA_MAX_VIDEO_MB: z.coerce.number().int().positive().default(50),
  CLOUDINARY_CLOUD_NAME: z.string().optional().default(""),
  CLOUDINARY_API_KEY: z.string().optional().default(""),
  CLOUDINARY_API_SECRET: z.string().optional().default(""),
  CLOUDINARY_FOLDER: z.string().optional().default("bijou-caffe"),
  PASSWORD_RESET_TTL_MINUTES: z.coerce.number().int().positive().max(1440).default(30),
  EMAIL_PROVIDER: z.enum(["none", "resend"]).default("none"),
  EMAIL_FROM: z.string().optional().default(""),
  RESEND_API_KEY: z.string().optional().default(""),
  VAPID_PUBLIC_KEY: z.string().optional().default(""),
  VAPID_PRIVATE_KEY: z.string().optional().default(""),
  VAPID_SUBJECT: z.string().optional().default(""),
});

export type Env = z.infer<typeof envSchema>;

let cached: Env | null = null;

export function getEnv(): Env {
  if (cached) return cached;
  // Accept common env name aliases used in deployment dashboards.
  const source = {
    ...process.env,
    MONGODB_URI: process.env.MONGODB_URI || process.env.MONGO_URI,
    SESSION_SECRET: process.env.SESSION_SECRET || process.env.JWT_ACCESS_SECRET,
  };
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `${i.path.join(".")}: ${i.message}`)
      .join("; ");
    throw new Error(`Invalid environment configuration: ${issues}`);
  }
  const env = parsed.data;
  if (env.NODE_ENV === "production") {
    if (!env.COOKIE_SECURE) {
      throw new Error("Invalid environment configuration: COOKIE_SECURE must be true in production");
    }
    if (env.SESSION_SECRET.includes("replace-with")) {
      throw new Error("Invalid environment configuration: SESSION_SECRET must be set to a strong value in production");
    }
  }
  cached = env;
  return env;
}

export function resetEnvCache() {
  cached = null;
}
