import { logger } from "../../config/logger.js";

export type SmsMessage = { to: string; body: string };
export type SmsSendResult = { ok: boolean; provider: string; providerRef: string | null; error?: string };

export interface SmsProvider {
  name: string;
  send(message: SmsMessage): Promise<SmsSendResult>;
}

class NoneSmsProvider implements SmsProvider {
  name = "none";
  async send(message: SmsMessage): Promise<SmsSendResult> {
    logger.warn({ to: maskPhone(message.to) }, "sms.skipped_no_provider");
    return { ok: false, provider: this.name, providerRef: null, error: "SMS provider not configured" };
  }
}

export function getSmsProvider(): SmsProvider {
  // No SMS provider configured. Add a provider implementation here when credentials exist.
  return new NoneSmsProvider();
}

export function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 4) return "***";
  return `${"*".repeat(Math.max(0, digits.length - 4))}${digits.slice(-4)}`;
}
