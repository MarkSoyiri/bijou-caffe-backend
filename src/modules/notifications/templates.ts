type ResetEmailInput = {
  recipientName: string;
  resetUrl: string;
  expiresInMinutes: number;
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function layout(content: string, preheader: string): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Bijou Caffe</title>
  </head>
  <body style="margin:0;padding:0;background:#f6f7f5;font-family:Arial,Helvetica,sans-serif;color:#111111;">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preheader)}</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f6f7f5;padding:24px 12px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border:1px solid #e7e7e2;border-radius:16px;overflow:hidden;">
            <tr>
              <td style="background:#0a0a0a;padding:24px 28px;">
                <div style="font-size:12px;letter-spacing:2px;text-transform:uppercase;color:#b7d7c2;margin-bottom:8px;">Bijou Caffe</div>
                <div style="font-size:24px;line-height:1.2;color:#ffffff;font-weight:700;">Good food, thoughtfully made.</div>
              </td>
            </tr>
            <tr>
              <td style="padding:28px;">${content}</td>
            </tr>
            <tr>
              <td style="padding:18px 28px;border-top:1px solid #ececea;color:#666666;font-size:12px;line-height:1.6;">
                Bijou Caffe, Kumasi, Ghana<br />
                This is an automated message. Please do not share secure links.
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export function buildPasswordResetEmail(input: ResetEmailInput) {
  const name = escapeHtml(input.recipientName || "there");
  const resetUrl = escapeHtml(input.resetUrl);
  const minutes = input.expiresInMinutes;
  const subject = "Reset your Bijou Caffe password";
  const html = layout(`
    <p style="margin:0 0 16px;font-size:16px;line-height:1.7;">Hi ${name},</p>
    <p style="margin:0 0 16px;font-size:15px;line-height:1.7;color:#333333;">We received a request to reset the password for your Bijou Caffe account.</p>
    <p style="margin:0 0 24px;">
      <a href="${resetUrl}" style="display:inline-block;background:#1f7a4d;color:#ffffff;text-decoration:none;padding:14px 22px;border-radius:10px;font-weight:700;font-size:14px;">Reset Password</a>
    </p>
    <p style="margin:0 0 12px;font-size:14px;line-height:1.7;color:#333333;">This link will expire in ${minutes} minutes and can only be used once.</p>
    <p style="margin:0 0 12px;font-size:14px;line-height:1.7;color:#333333;">If you did not request a password reset, you can safely ignore this email. Your password will not change.</p>
    <p style="margin:0;font-size:12px;line-height:1.7;color:#666666;word-break:break-word;">If the button does not work, copy and paste this link into your browser:<br /><span style="color:#1f7a4d;">${resetUrl}</span></p>
  `, "Reset your Bijou Caffe password. This link expires soon.");

  const text = [
    `Hi ${input.recipientName || "there"},`,
    "",
    "We received a request to reset the password for your Bijou Caffe account.",
    "",
    `Reset your password: ${input.resetUrl}`,
    "",
    `This link expires in ${minutes} minutes and can only be used once.`,
    "If you did not request a password reset, you can ignore this email.",
  ].join("\n");

  return { subject, html, text };
}

export function formatMoneyGhs(pesewas: number): string {
  return `GHS ${(pesewas / 100).toFixed(2)}`;
}

export function buildOrderConfirmationEmail(input: {
  firstName?: string | null;
  orderReference: string;
  totalPesewas: number;
  fulfilmentType: string;
  trackingUrl: string;
  paymentUrl?: string;
  items: Array<{ name: string; quantity: number; lineTotalPesewas: number }>;
}) {
  const name = escapeHtml(input.firstName || "there");
  const ref = escapeHtml(input.orderReference);
  const total = formatMoneyGhs(input.totalPesewas);
  const fulfilment = escapeHtml(input.fulfilmentType === "DELIVERY" ? "Delivery" : "Pickup");
  const trackingUrl = escapeHtml(input.trackingUrl);
  const paymentUrl = escapeHtml(input.paymentUrl || input.trackingUrl);
  const rows = input.items.map((i) => `
      <tr>
        <td style="padding:8px 0;border-bottom:1px solid #f0f0ee;font-size:14px;color:#333;">${escapeHtml(i.name)} × ${i.quantity}</td>
        <td style="padding:8px 0;border-bottom:1px solid #f0f0ee;font-size:14px;color:#333;text-align:right;">${formatMoneyGhs(i.lineTotalPesewas)}</td>
      </tr>`).join("");
  const subject = `Your order has been received (${input.orderReference}) - Bijou Caffe`;
  const html = layout(`
    <p style="margin:0 0 16px;font-size:16px;line-height:1.7;">Hi ${name},</p>
    <p style="margin:0 0 10px;font-size:18px;line-height:1.4;font-weight:700;color:#111;">Your order has been received!</p>
    <p style="margin:0 0 16px;font-size:15px;line-height:1.7;color:#333333;">We’ve received your order, but it isn’t confirmed yet. Please complete your payment to confirm your order.</p>
    <p style="margin:0 0 16px;font-size:14px;line-height:1.7;"><strong>Order reference:</strong> ${ref}<br /><strong>Payment status:</strong> Awaiting Payment<br /><strong>Fulfilment:</strong> ${fulfilment}<br /><strong>Amount due:</strong> ${escapeHtml(total)}</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 16px;">${rows}</table>
    <p style="margin:0 0 24px;font-size:15px;font-weight:700;color:#111;">Amount due: ${escapeHtml(total)}</p>
    <p style="margin:0;"><a href="${paymentUrl}" style="display:inline-block;background:#1f7a4d;color:#ffffff;text-decoration:none;padding:14px 22px;border-radius:10px;font-weight:700;font-size:14px;">Complete Payment</a></p>
  `, `We received your Bijou Caffe order ${input.orderReference}. Complete payment to confirm it.`);
  const text = `Hi ${input.firstName || "there"},\n\nYour order has been received!\nWe’ve received your order ${input.orderReference}, but it isn’t confirmed yet. Please complete your payment to confirm your order.\n\nOrder reference: ${input.orderReference}\nPayment status: Awaiting Payment\nFulfilment: ${fulfilment}\nAmount due: ${total}\n\nComplete payment: ${input.paymentUrl || input.trackingUrl}`;
  return { subject, html, text };
}

export function buildPaymentConfirmationEmail(input: {
  firstName?: string | null;
  orderReference: string;
  amountPesewas: number;
  trackingUrl: string;
}) {
  const name = escapeHtml(input.firstName || "there");
  const ref = escapeHtml(input.orderReference);
  const amount = formatMoneyGhs(input.amountPesewas);
  const trackingUrl = escapeHtml(input.trackingUrl);
  const subject = `Your order is confirmed (${input.orderReference}) - Bijou Caffe`;
  const html = layout(`
    <p style="margin:0 0 16px;font-size:16px;line-height:1.7;">Hi ${name},</p>
    <p style="margin:0 0 10px;font-size:18px;line-height:1.4;font-weight:700;color:#111;">Your order is confirmed!</p>
    <p style="margin:0 0 16px;font-size:15px;line-height:1.7;color:#333333;">Your payment was successful and your order is now confirmed. We’re getting everything ready for you!</p>
    <p style="margin:0 0 20px;font-size:14px;line-height:1.7;"><strong>Order reference:</strong> ${ref}<br /><strong>Amount paid:</strong> ${escapeHtml(amount)}</p>
    <p style="margin:0;"><a href="${trackingUrl}" style="display:inline-block;background:#1f7a4d;color:#ffffff;text-decoration:none;padding:14px 22px;border-radius:10px;font-weight:700;font-size:14px;">View Order</a></p>
  `, `Your Bijou Caffe order ${input.orderReference} is confirmed.`);
  const text = `Hi ${input.firstName || "there"},\n\nYour order is confirmed!\nYour payment was successful and your order is now confirmed. We’re getting everything ready for you!\n\nOrder reference: ${input.orderReference}\nAmount paid: ${amount}\nView order: ${input.trackingUrl}`;
  return { subject, html, text };
}

export function buildOrderStatusEmail(input: {
  firstName?: string | null;
  orderReference: string;
  title: string;
  message: string;
  trackingUrl: string;
}) {
  const name = escapeHtml(input.firstName || "there");
  const ref = escapeHtml(input.orderReference);
  const title = escapeHtml(input.title);
  const message = escapeHtml(input.message);
  const trackingUrl = escapeHtml(input.trackingUrl);
  const subject = `${input.title} (${input.orderReference}) - Bijou Caffe`;
  const html = layout(`
    <p style="margin:0 0 16px;font-size:16px;line-height:1.7;">Hi ${name},</p>
    <p style="margin:0 0 10px;font-size:18px;line-height:1.4;font-weight:700;color:#111;">${title}</p>
    <p style="margin:0 0 16px;font-size:15px;line-height:1.7;color:#333333;">${message}</p>
    <p style="margin:0 0 20px;font-size:14px;line-height:1.7;"><strong>Order reference:</strong> ${ref}</p>
    <p style="margin:0;"><a href="${trackingUrl}" style="display:inline-block;background:#1f7a4d;color:#ffffff;text-decoration:none;padding:14px 22px;border-radius:10px;font-weight:700;font-size:14px;">Track Order</a></p>
  `, `${input.title} for order ${input.orderReference}.`);
  const text = `Hi ${input.firstName || "there"},\n\n${input.title}\n${input.message}\nOrder reference: ${input.orderReference}\nTrack: ${input.trackingUrl}`;
  return { subject, html, text };
}
