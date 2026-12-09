import { createApp } from "../dist/app.js";
import { connectDb } from "../dist/config/db.js";

let appPromise;
let dbConnected = false;

async function getApp() {
  if (!appPromise) {
    appPromise = Promise.resolve().then(() => createApp());
  }
  return appPromise;
}

export default async function handler(req, res) {
  try {
    if (!dbConnected) {
      await connectDb();
      dbConnected = true;
    }
    const app = await getApp();
    return app(req, res);
  } catch (err) {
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
