import pinoHttp from "pino-http";
import { logger } from "../config/logger.js";

const pinoHttpFn = pinoHttp as unknown as (opts: Record<string, unknown>) => any;

export const requestLogger = pinoHttpFn({
  logger,
  autoLogging: {
    ignore: (req: { url?: string }) => req.url === "/api/v1/health",
  },
});
