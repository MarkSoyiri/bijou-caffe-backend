import http from "node:http";
import { fileURLToPath } from "node:url";
import { createApp } from "./app.js";
import { connectDb } from "./config/db.js";
import { getEnv } from "./config/env.js";
import { logger } from "./config/logger.js";
import { createSocketServer } from "./sockets/index.js";

export async function startServer() {
  const env = getEnv();
  await connectDb();
  const app = createApp();
  const server = http.createServer(app);
  createSocketServer(server);

  await new Promise<void>((resolve) => {
    server.listen(env.API_PORT, env.API_HOST, () => {
      logger.info({ port: env.API_PORT, host: env.API_HOST }, "API server listening");
      resolve();
    });
  });

  return server;
}

const isMain = process.argv[1] === fileURLToPath(import.meta.url);
if (isMain) {
  startServer().catch((err) => {
    logger.fatal({ err }, "Failed to start server");
    process.exit(1);
  });
}
