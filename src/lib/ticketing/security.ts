import { ticketingPreview } from "./preview";
import {
  createHmac,
  randomBytes,
  timingSafeEqual,
  scryptSync,
} from "node:crypto";

function secret(name: string) {
  const value = process.env[name];
  if (!value || value.length < 32)
    throw new Error(`${name} must contain at least 32 characters.`);
  return value;
}
export function safeEqual(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
export function signature(value: string, key = "TICKET_SECRET") {
  const message = ticketingPreview ? `preview:${value}` : value;
  return createHmac("sha256", secret(key)).update(message).digest("base64url");
}
export function orderToken(id: string) {
  return signature(`order:${id}`);
}
export function validOrderToken(id: string, token: string) {
  return safeEqual(orderToken(id), token);
}
export function qrToken(id: string, eventId: string) {
  const value = `${id}.${eventId}`;
  return `${value}.${signature(`ticket:${value}`)}`;
}
export function parseQrToken(value: string) {
  const [id, eventId, mac, extra] = value.split(".");
  if (
    !id ||
    !eventId ||
    !mac ||
    extra ||
    !safeEqual(signature(`ticket:${id}.${eventId}`), mac)
  )
    throw new Error("This ticket is invalid or has been altered.");
  return { id, eventId };
}
export function validWebhook(body: string, header: string | null) {
  if (ticketingPreview) return false;
  const key = process.env.PAYSTACK_SECRET_KEY;
  if (!key?.startsWith("sk_live_") || !header) return false;
  return safeEqual(
    createHmac("sha512", key).update(body).digest("hex"),
    header,
  );
}
export function passwordMatches(input: string) {
  const stored = process.env.ADMIN_PASSWORD;
  if (!stored || stored.length < 12 || input.length > 256) return false;
  return timingSafeEqual(
    scryptSync(input, "cavic-admin-v1", 64),
    scryptSync(stored, "cavic-admin-v1", 64),
  );
}
/** Staff passwords: scrypt with a random salt per person. */
export function hashPassword(password: string) {
  const salt = randomBytes(16).toString("base64url");
  return `scrypt$${salt}$${scryptSync(password, salt, 64).toString("base64url")}`;
}
export function staffPasswordMatches(input: string, stored: string) {
  const [kind, salt, hash] = stored.split("$");
  if (kind !== "scrypt" || !salt || !hash || input.length > 256) return false;
  return safeEqual(scryptSync(input, salt, 64).toString("base64url"), hash);
}
export type SessionData =
  | { kind: "owner"; email: string; ov: number; expires: number }
  | { kind: "staff"; sid: string; v: number; expires: number };
/**
 * The owner signs in with ADMIN_EMAIL (or the email chosen through recovery); staff sessions name their account.
 * Owner sessions carry the owner session version, so a password recovery
 * signs out every owner session issued before it.
 */
export function makeSession(
  staff?: { id: string; session_version: number },
  ownerVersion = 0,
  ownerEmail = process.env.ADMIN_EMAIL,
) {
  const expires = Date.now() + 12 * 3600000;
  const data = staff
    ? { kind: "staff", sid: staff.id, v: staff.session_version, expires }
    : { email: ownerEmail?.toLowerCase(), ov: ownerVersion, expires };
  const payload = Buffer.from(JSON.stringify(data)).toString("base64url");
  return `${payload}.${signature(`session:${payload}`, "AUTH_SECRET")}`;
}
export function readSession(value?: string): SessionData | undefined {
  if (!value) return undefined;
  try {
    const [payload, mac, extra] = value.split(".");
    if (
      extra ||
      !payload ||
      !mac ||
      !safeEqual(signature(`session:${payload}`, "AUTH_SECRET"), mac)
    )
      return undefined;
    const data = JSON.parse(Buffer.from(payload, "base64url").toString());
    if (!(data.expires > Date.now())) return undefined;
    if (data.kind === "staff" && typeof data.sid === "string")
      return { kind: "staff", sid: data.sid, v: Number(data.v), expires: data.expires };
    // The owner's email and session version are checked against the database in currentUser.
    if (data.kind !== "staff" && typeof data.email === "string" && data.email)
      return { kind: "owner", email: data.email, ov: Number(data.ov) || 0, expires: data.expires };
    return undefined;
  } catch {
    return undefined;
  }
}
/** Signature and expiry only; staff accounts are re-checked against the database on every request. */
export function validSession(value?: string) {
  return Boolean(readSession(value));
}
export function appUrl() {
  const value = ticketingPreview && process.env.VERCEL_URL
    ? `https://${process.env.VERCEL_URL}`
    : process.env.APP_URL;
  if (!value) throw new Error("APP_URL is not configured.");
  const url = new URL(value);
  if (
    process.env.NODE_ENV === "production" &&
    url.protocol !== "https:" &&
    !["localhost", "127.0.0.1"].includes(url.hostname)
  )
    throw new Error("APP_URL must use HTTPS.");
  return url.origin;
}
export function orderUrl(id: string) {
  return `${appUrl()}/orders/${id}?token=${orderToken(id)}`;
}
