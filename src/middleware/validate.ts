import type { NextFunction, Request, Response } from "express";
import { ZodError, type ZodSchema } from "zod";
import { badRequest } from "../utils/errors.js";

export function validateBody<T>(schema: ZodSchema<T>) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      return next(badRequest("Invalid request body", formatZodError(result.error)));
    }
    req.body = result.data;
    next();
  };
}

export function formatZodError(error: ZodError) {
  return error.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
}
