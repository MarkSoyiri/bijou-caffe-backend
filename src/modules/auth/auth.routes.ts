import { Router } from "express";
import { forgotPasswordSchema, loginSchema, registerCustomerSchema, resetPasswordSchema } from "@bijou/shared";
import { validateBody } from "../../middleware/validate.js";
import { authenticate } from "../../middleware/authenticate.js";
import * as controller from "./auth.controller.js";

export const authRouter = Router();

authRouter.post("/register", validateBody(registerCustomerSchema), controller.register);
authRouter.post("/login", validateBody(loginSchema), controller.login);
authRouter.post("/google", controller.google);
authRouter.post("/forgot-password", validateBody(forgotPasswordSchema), controller.forgotPassword);
authRouter.get("/reset-password/validate", controller.validateResetToken);
authRouter.post("/reset-password", validateBody(resetPasswordSchema), controller.resetPassword);
authRouter.post("/logout", controller.logout);
authRouter.get("/me", authenticate, controller.me);
