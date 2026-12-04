import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../../utils/async-handler.js";
import { ok } from "../../utils/response.js";
import { badRequest } from "../../utils/errors.js";
import { ContactMessageModel } from "./contact.model.js";

export const contactRouter = Router();

const submitSchema = z.object({
  fullName: z.string().trim().min(2, "Full name is required").max(120),
  email: z.string().trim().email("Valid email is required").max(200),
  phone: z.string().trim().max(40).optional().nullable(),
  subject: z.string().trim().min(2, "Subject is required").max(160),
  message: z.string().trim().min(10, "Message must be at least 10 characters").max(4000),
});

contactRouter.post("/", asyncHandler(async (req, res) => {
  const parsed = submitSchema.safeParse(req.body ?? {});
  if (!parsed.success) throw badRequest("Invalid contact form submission", parsed.error.issues);

  const recentDuplicate = await ContactMessageModel.findOne({
    email: parsed.data.email.toLowerCase(),
    subject: parsed.data.subject,
    message: parsed.data.message,
    createdAt: { $gte: new Date(Date.now() - 10 * 60 * 1000) },
  }).lean();
  if (recentDuplicate) {
    return ok(res, {
      submitted: true,
      delivery: "stored",
      duplicate: true,
      message: "Your message has already been received. Our team will review it and get back to you shortly.",
      id: String((recentDuplicate as any)._id),
    }, 200);
  }

  const doc = await ContactMessageModel.create({
    fullName: parsed.data.fullName,
    email: parsed.data.email.toLowerCase(),
    phone: parsed.data.phone?.trim() || null,
    subject: parsed.data.subject,
    message: parsed.data.message,
    status: "NEW",
  });

  // No email provider configured - message is persisted for admin review.
  return ok(res, {
    submitted: true,
    delivery: "stored",
    message: "Your message has been received. Our team will review it and get back to you shortly.",
    id: String(doc._id),
  }, 201);
}));
