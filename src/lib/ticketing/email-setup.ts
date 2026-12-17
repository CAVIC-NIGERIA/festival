import { audit, db } from "./db";
import { emailSender } from "./email";
import { HttpError } from "./http";
import { ticketingPreview } from "./preview";

/**
 * Email setup from the dashboard, for when the server environment (Vercel)
 * cannot be changed: checks the Resend sending domain, asks Resend to verify
 * it, and stores the sender address in the database.
 */
export const SENDING_DOMAIN = "mail.cavicfestival.africa";

type Fetch = typeof fetch;
let fetcher: Fetch = (...args) => fetch(...args);
/** Tests only: replace the HTTP client. */
export function useEmailFetch(f: Fetch | undefined) {
  fetcher = f || ((...args) => fetch(...args));
}

type DomainRecord = { record: string; name: string; type: string; status: string };
export type EmailSetup = {
  key: boolean;
  fromEnvironment: boolean;
  sender: string;
  domain: { id: string; name: string; status: string; records: DomainRecord[] } | null;
  problem?: string;
};

async function resend(path: string, method = "GET") {
  const key = process.env.RESEND_API_KEY;
  if (!key) throw new HttpError("The Resend key is not installed on the server.", 400);
  const response = await fetcher(`https://api.resend.com${path}`, {
    method,
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const restricted =
      response.status === 401 || response.status === 403 || /restricted/i.test(String(body?.name));
    throw new HttpError(
      restricted
        ? "The site's Resend key may only send emails, so it can't check the domain. Resend checks new DNS records by itself for a while; otherwise this step needs the Resend dashboard."
        : `Resend said: ${body?.message || response.statusText}`,
      restricted ? 403 : 502,
    );
  }
  return body;
}

async function findDomain() {
  const list = await resend("/domains");
  const found = (list?.data || []).find(
    (d: { name: string }) => d.name?.toLowerCase() === SENDING_DOMAIN,
  );
  if (!found) return null;
  const full = await resend(`/domains/${found.id}`);
  return {
    id: String(full.id),
    name: String(full.name),
    status: String(full.status),
    records: ((full.records || []) as DomainRecord[]).map((r) => ({
      record: r.record,
      name: r.name,
      type: r.type,
      status: r.status,
    })),
  };
}

export async function emailSetup(): Promise<EmailSetup> {
  const base = {
    key: Boolean(process.env.RESEND_API_KEY) && !ticketingPreview,
    fromEnvironment: Boolean(process.env.EMAIL_FROM),
    sender: await emailSender(),
    domain: null,
  };
  if (!base.key) return { ...base, problem: "The Resend key is not installed on the server." };
  try {
    return { ...base, domain: await findDomain() };
  } catch (error) {
    return { ...base, problem: error instanceof Error ? error.message : "Resend could not be reached." };
  }
}

/** Asks Resend to check the DNS records again, then reports the result. */
export async function verifyEmailDomain(actor: string) {
  const domain = await findDomain();
  if (!domain)
    throw new HttpError(`${SENDING_DOMAIN} is not in the site's Resend account.`, 404);
  if (domain.status !== "verified") await resend(`/domains/${domain.id}/verify`, "POST");
  await audit(actor, "verify_email_domain", { domain: SENDING_DOMAIN });
  return emailSetup();
}

/** Saves the sender, once Resend reports the domain as verified. */
export async function saveEmailSender(input: { name?: unknown; local?: unknown }, actor: string) {
  if (process.env.EMAIL_FROM)
    throw new HttpError("The sender is already set in the server environment.", 400);
  const name = String(input.name || "").replace(/[<>"\r\n]/g, "").trim().slice(0, 60);
  const local = String(input.local || "").trim().toLowerCase();
  if (!name) throw new HttpError("Enter the name people will see, such as Cavic Festival.", 400);
  if (!/^[a-z0-9][a-z0-9._-]{0,40}$/.test(local))
    throw new HttpError("Use letters, numbers, dots or dashes before the @, such as tickets.", 400);
  const domain = await findDomain();
  if (domain?.status !== "verified")
    throw new HttpError(`Resend hasn't verified ${SENDING_DOMAIN} yet. Check again in a little while.`, 400);
  const sender = `${name} <${local}@${SENDING_DOMAIN}>`;
  await db()
    .prepare(
      "INSERT INTO settings (key,value) VALUES ('email_from',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
    )
    .run(sender);
  await audit(actor, "save_email_sender", { sender });
  return emailSetup();
}
