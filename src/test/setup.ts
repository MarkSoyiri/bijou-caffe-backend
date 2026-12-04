import { afterAll, beforeAll, beforeEach } from "vitest";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";

process.env.NODE_ENV = "test";
process.env.API_PORT = "4001";
process.env.API_HOST = "127.0.0.1";
process.env.MONGODB_URI = process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/bijou-test";
process.env.CORS_ORIGINS = "http://localhost:3000";
process.env.SESSION_SECRET = "test-session-secret-test-session-secret-1234";
process.env.SESSION_COOKIE_NAME = "bijou.sid";
process.env.SESSION_TTL_DAYS = "7";
process.env.COOKIE_SECURE = "false";
process.env.COOKIE_SAMESITE = "lax";
process.env.RATE_LIMIT_WINDOW_MS = "900000";
process.env.RATE_LIMIT_MAX = "1000";
process.env.AUTH_RATE_LIMIT_MAX = "1000";

let mongo: MongoMemoryServer | null = null;

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongo.getUri();
  const { resetEnvCache } = await import("../config/env.js");
  resetEnvCache();
  const { connectDb } = await import("../config/db.js");
  await connectDb(process.env.MONGODB_URI);
});

beforeEach(async () => {
  if (mongoose.connection.readyState !== 1) return;
  const collections = await mongoose.connection.db!.collections();
  for (const c of collections) {
    await c.deleteMany({});
  }
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongo) await mongo.stop();
});
