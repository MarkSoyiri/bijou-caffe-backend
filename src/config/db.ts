import mongoose from "mongoose";
import { getEnv } from "./env.js";
import { logger } from "./logger.js";

export async function connectDb(uri?: string): Promise<void> {
  const env = getEnv();
  const mongoUri = uri ?? env.MONGODB_URI;
  mongoose.set("strictQuery", true);
  await mongoose.connect(mongoUri, {
    autoIndex: env.NODE_ENV !== "production",
    serverSelectionTimeoutMS: 10000,
  });
  logger.info("MongoDB connected");
}

export async function disconnectDb(): Promise<void> {
  await mongoose.disconnect();
  logger.info("MongoDB disconnected");
}
