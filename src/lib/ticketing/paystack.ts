import { ticketingPreview } from "./preview";
import { fulfillPayment, type Payment } from "./orders";
import { atomic, audit, db, orderById } from "./db";
import { orderUrl } from "./security";
import { HttpError } from "./http";
import type { Order } from "./types";

export function paymentsReady() {
  return !ticketingPreview && process.env.PAYSTACK_SECRET_KEY?.startsWith("sk_live_") === true;
}
async function paystack<T>(path: string, body?: object): Promise<T> {
  if (!paymentsReady())
    throw new HttpError(
      "Live payments are not configured yet. Please contact the organiser.",
      503,
    );
  const response = await fetch(`https://api.paystack.co/${path}`, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY}`,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
  });
  const payload = await response.json();
  if (!response.ok || !payload.status)
    throw new HttpError(
      "Paystack could not complete the request. Please try again.",
      502,
    );
  return payload.data as T;
}
export function initializePayment(order: Order) {
  return paystack<{ access_code: string; reference: string }>(
    "transaction/initialize",
    {
      reference: order.reference,
      amount: order.amount,
      email: order.email,
      currency: order.currency,
      callback_url: orderUrl(order.id),
      metadata: { order_id: order.id, event_id: order.event_id },
    },
  );
}
export async function verifyPayment(orderId: string) {
  const order = await orderById(orderId);
  if (!order) throw new HttpError("Order not found.", 404);
  if (order.source === "comp")
    throw new HttpError("Complimentary orders have no payment to check.");
  await db()
    .prepare("UPDATE orders SET last_verified_at=? WHERE id=?")
    .run(Date.now(), order.id);
  const payment = await paystack<Payment>(
    `transaction/verify/${encodeURIComponent(order.reference)}`,
  );
  if (payment.reference !== order.reference)
    throw new HttpError("Payment reference mismatch.", 502);
  await fulfillPayment(payment);
  return (await orderById(orderId))!;
}

/**
 * Full refund through Paystack. Tickets are cancelled straight away so they
 * cannot be used; Paystack then returns the money to the buyer.
 */
export async function refundOrder(orderId: string, actor: string) {
  const order = await orderById(orderId);
  if (!order) throw new HttpError("Order not found.", 404);
  if (order.source === "comp")
    throw new HttpError("Complimentary tickets were not paid for. Cancel them instead.");
  if (order.status !== "paid" && order.status !== "review")
    throw new HttpError("Only paid orders can be refunded.");
  await paystack<{ status: string }>("refund", {
    transaction: order.reference,
    merchant_note: `Cavic refund by ${actor}`,
  });
  await atomic(async () => {
    await db()
      .prepare("UPDATE orders SET status='reversed', note=? WHERE id=?")
      .run(
        `Refund requested ${new Date().toISOString().slice(0, 10)} by ${actor}`,
        order.id,
      );
    await db().prepare("UPDATE tickets SET voided=1 WHERE order_id=?").run(order.id);
    await audit(actor, "refund", { order: order.id, amount: order.amount });
  });
}
/** Cancel tickets without moving money: comps, or refunds settled outside Paystack. */
export async function cancelOrder(orderId: string, actor: string, reason: string) {
  const order = await orderById(orderId);
  if (!order) throw new HttpError("Order not found.", 404);
  if (order.status !== "paid" && order.status !== "review")
    throw new HttpError("This order has no active tickets.");
  await atomic(async () => {
    await db()
      .prepare("UPDATE orders SET status='reversed', note=? WHERE id=?")
      .run(`Cancelled by ${actor}${reason ? `: ${reason}` : ""}`, order.id);
    await db().prepare("UPDATE tickets SET voided=1 WHERE order_id=?").run(order.id);
    await audit(actor, "cancel", { order: order.id, reason });
  });
}
