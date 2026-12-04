import { Router } from "express";
import multer from "multer";
import { PERMISSIONS } from "@bijou/shared";
import { requirePermission } from "../../middleware/authorize.js";
import { uploadMedia } from "./media.controller.js";

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 55 * 1024 * 1024 }, // hard cap; service enforces type-specific limits
});

export const adminMediaRouter = Router();

adminMediaRouter.post(
  "/upload",
  requirePermission(PERMISSIONS.ADMIN_MEDIA_MANAGE),
  upload.single("file"),
  uploadMedia
);
