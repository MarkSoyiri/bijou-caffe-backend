import crypto from "node:crypto";
import { getEnv } from "../../config/env.js";
import { badRequest } from "../../utils/errors.js";

export interface PaystackInitializeInput {
  email: string;
  amount: number; // pesewas
  reference: string;
  callbackUrl: string;
  channels?: string[];
  metadata?: Record<string, unknown>;
}

export interface PaystackInitializeResult {
  authorizationUrl: string;
  accessCode: string;
  reference: string;
}

export interface PaystackVerifyResult {
  status: string;
  reference: string;
  amount: number;
  currency: string;
  paidAt: string | null;
  channel: string | null;
  gatewayResponse: string | null;
  transactionId: string | null;
  customerEmail: string | null;
  authorization: { channel: string | null } | null;
  raw: unknown;
}

function getSecretKey() {
  const env = getEnv();
  if (!env.PAYSTACK_SECRET_KEY) throw badRequest("Payment gateway is not configured");
  return env.PAYSTACK_SECRET_KEY;
}

async function paystackRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const env = getEnv();
  const secret = getSecretKey();
  const res = await fetch(`${env.PAYSTACK_BASE_URL}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${secret}`,
      "Content-Type": "application/json",
      ...(init.headers || {}),
    },
  });
  const data = (await res.json().catch(() => null)) as any;
  if (!res.ok || !data?.status) {
    const message = data?.message || "Paystack request failed";
    throw badRequest(message, data);
  }
  return data as T;
}

export async function initializeTransaction(input: PaystackInitializeInput): Promise<PaystackInitializeResult> {
  const data = await paystackRequest<{ status: boolean; data: { authorization_url: string; access_code: string; reference: string } }>(
    "/transaction/initialize",
    {
      method: "POST",
      body: JSON.stringify({
        email: input.email,
        amount: input.amount,
        reference: input.reference,
        callback_url: input.callbackUrl,
        channels: input.channels,
        metadata: input.metadata,
        currency: "GHS",
      }),
    },
  );
  return {
    authorizationUrl: data.data.authorization_url,
    accessCode: data.data.access_code,
    reference: data.data.reference,
  };
}

export async function verifyTransaction(reference: string): Promise<PaystackVerifyResult> {
  const data = await paystackRequest<{ status: boolean; data: any }>(`/transaction/verify/${encodeURIComponent(reference)}`);
  const tx = data.data;
  return {
    status: String(tx?.status ?? ""),
    reference: String(tx?.reference ?? reference),
    amount: Number(tx?.amount ?? 0),
    currency: String(tx?.currency ?? "GHS"),
    paidAt: tx?.paid_at ? String(tx.paid_at) : null,
    channel: tx?.channel ? String(tx.channel) : null,
    gatewayResponse: tx?.gateway_response ? String(tx.gateway_response) : null,
    transactionId: tx?.id !== undefined && tx?.id !== null ? String(tx.id) : null,
    customerEmail: tx?.customer?.email ? String(tx.customer.email) : null,
    authorization: tx?.authorization ? { channel: tx.authorization.channel ?? null } : null,
    raw: tx,
  };
}

export async function createRefund(input: { transaction: string; amount?: number; merchantNote?: string; customerNote?: string }) {
  const data = await paystackRequest<{ status: boolean; message?: string; data: any }>("/refund", {
    method: "POST",
    body: JSON.stringify({
      transaction: input.transaction,
      amount: input.amount,
      merchant_note: input.merchantNote,
      customer_note: input.customerNote,
      currency: "GHS",
    }),
  });
  return { status: !!data.status, message: data.message ?? null, refund: data.data };
}

export function verifyWebhookSignature(rawBody: Buffer, signatureHeader: string | undefined): boolean {
  const secret = getSecretKey();
  if (!signatureHeader) return false;
  const hash = crypto.createHmac("sha512", secret).update(rawBody).digest("hex");
  try {
    const a = Buffer.from(hash);
    const b = Buffer.from(signatureHeader);
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}
