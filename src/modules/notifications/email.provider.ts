import { getEnv } from "../../config/env.js";
import { logger } from "../../config/logger.js";

export type EmailMessage = {
  to: string;
  subject: string;
  html: string;
  text: string;
  replyTo?: string;
};

export type EmailSendResult = {
  ok: boolean;
  provider: string;
  providerRef: string | null;
  error?: string;
};

export interface EmailProvider {
  name: string;
  send(message: EmailMessage): Promise<EmailSendResult>;
}

class NoneEmailProvider implements EmailProvider {
  name = "none";
  async send(message: EmailMessage): Promise<EmailSendResult> {
    logger.warn({ to: maskEmail(message.to), subject: message.subject }, "email.skipped_no_provider");
    return { ok: false, provider: this.name, providerRef: null, error: "Email provider not configured" };
  }
}

class ResendEmailProvider implements EmailProvider {
  name = "resend";
  async send(message: EmailMessage): Promise<EmailSendResult> {
    const env = getEnv();
    if (!env.RESEND_API_KEY || !env.EMAIL_FROM) {
      return { ok: false, provider: this.name, providerRef: null, error: "Resend email provider is not configured" };
    }
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${env.RESEND_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: env.EMAIL_FROM,
          to: [message.to],
          subject: message.subject,
          html: message.html,
          text: message.text,
          ...(message.replyTo ? { reply_to: message.replyTo } : {}),
        }),
        signal: controller.signal,
      });
      const body = (await res.json().catch(() => null)) as { id?: string; message?: string; name?: string } | null;
      if (!res.ok) {
        const err = sanitizeProviderError(body?.message || body?.name || `Resend request failed (${res.status})`);
        logger.warn({ to: maskEmail(message.to), subject: message.subject, status: res.status }, "email.send_failed");
        return { ok: false, provider: this.name, providerRef: null, error: err };
      }
      return { ok: true, provider: this.name, providerRef: body?.id ?? null };
    } catch (err) {
      const msg = err instanceof Error && err.name === "AbortError" ? "Email provider timeout" : "Email provider request failed";
      logger.warn({ to: maskEmail(message.to), subject: message.subject, err: err instanceof Error ? err.message : String(err) }, "email.send_error");
      return { ok: false, provider: this.name, providerRef: null, error: msg };
    } finally {
      clearTimeout(timeout);
    }
  }
}

export function getEmailProvider(): EmailProvider {
  const env = getEnv();
  if (env.EMAIL_PROVIDER === "resend") return new ResendEmailProvider();
  return new NoneEmailProvider();
}

export function maskEmail(email: string): string {
  const [local, domain] = email.split("@");
  if (!domain) return "***";
  const safeLocal = local.length <= 2 ? `${local[0] ?? "*"}*` : `${local[0]}***${local[local.length - 1]}`;
  return `${safeLocal}@${domain}`;
}

export function sanitizeProviderError(message: string): string {
  return message.replace(/[A-Za-z0-9_\-]{20,}/g, "[redacted]").slice(0, 200);
}
