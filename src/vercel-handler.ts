import type { Request, Response } from "express";
import { createApp } from "./app.js";
import { connectDb } from "./config/db.js";

type AppType = ReturnType<typeof createApp>;

let appPromise: Promise<AppType> | null = null;
let dbConnected = false;

async function getApp(): Promise<AppType> {
  if (!appPromise) {
    appPromise = Promise.resolve().then(() => createApp());
  }
  return appPromise;
}

export default async function handler(req: Request, res: Response) {
  try {
    if (!dbConnected) {
      await connectDb();
      dbConnected = true;
    }
    const app = await getApp();
    return app(req, res);
  } catch (err) {
    // Avoid leaking secrets; log for Vercel runtime logs.
    console.error("api_handler_fatal", err instanceof Error ? err.stack || err.message : err);
    if (!res.headersSent) {
      res.status(500).json({
        ok: false,
        error: {
          code: "INTERNAL_ERROR",
          message: "Server configuration or startup error. Check deployment environment variables and logs.",
        },
      });
    }
  }
}

export const config = {
  api: {
    bodyParser: false,
  },
};
