import pino, { type Logger } from "pino";
import { getEnv } from "./env.js";

let _logger: Logger | null = null;

export function createLogger(): Logger {
  const env = getEnv();
  return pino({
    level: env.NODE_ENV === "test" ? "silent" : env.NODE_ENV === "production" ? "info" : "debug",
    base: undefined,
    timestamp: pino.stdTimeFunctions.isoTime,
  });
}

export function getLogger(): Logger {
  if (!_logger) _logger = createLogger();
  return _logger;
}

export const logger: Logger = new Proxy({} as Logger, {
  get(_target, prop) {
    const real = getLogger() as any;
    const value = real[prop];
    return typeof value === "function" ? value.bind(real) : value;
  },
});
