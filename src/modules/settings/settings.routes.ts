import { Router } from "express";
import * as controller from "./settings.controller.js";

export const settingsRouter = Router();

settingsRouter.get("/public", controller.getPublicSettings);
