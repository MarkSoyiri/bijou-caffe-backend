import { Router } from "express";
import * as controller from "./product.controller.js";

export const productRouter = Router();

productRouter.get("/", controller.listProducts);
productRouter.get("/:slug", controller.getProductBySlug);
