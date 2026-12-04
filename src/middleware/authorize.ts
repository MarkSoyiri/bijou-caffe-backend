import type { NextFunction, Request, Response } from "express";
import { hasPermission, type Permission, type Role } from "@bijou/shared";
import { forbidden, unauthorized } from "../utils/errors.js";

export function requireRoles(...roles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.authUser) return next(unauthorized());
    if (!roles.includes(req.authUser.role)) {
      return next(forbidden("You do not have access to this resource"));
    }
    next();
  };
}

export function requirePermission(permission: Permission) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.authUser) return next(unauthorized());
    if (!hasPermission(req.authUser.role, permission)) {
      return next(forbidden("You do not have permission to perform this action"));
    }
    next();
  };
}
