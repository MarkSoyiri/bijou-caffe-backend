import { Router } from "express";
import { loginSchema, registerCustomerSchema } from "@bijou/shared";
import { validateBody } from "../../middleware/validate.js";
import { authenticate } from "../../middleware/authenticate.js";
import * as controller from "./auth.controller.js";

export const authRouter = Router();

authRouter.post("/register", validateBody(registerCustomerSchema), controller.register);
authRouter.post("/login", validateBody(loginSchema), controller.login);
authRouter.post("/google", controller.google);
authRouter.post("/logout", controller.logout);
authRouter.get("/me", authenticate, controller.me);
