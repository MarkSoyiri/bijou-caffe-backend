import { Router } from "express";
import * as controller from "./experience.controller.js";

export const experienceRouter = Router();

experienceRouter.get("/", controller.listPublicExperiences);
experienceRouter.get("/:slug", controller.getPublicExperienceBySlug);
