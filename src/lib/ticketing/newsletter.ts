import { Resend } from "resend";
import { z } from "zod";
import { audit, db, randomUUID } from "./db";
import { emailReady, emailSender } from "./email";
import { HttpError } from "./http";

/**
 * Newsletters go out as Resend Broadcasts to a Resend segment that mirrors the
 * website mailing list. Resend adds the unsubscribe link and records
 * unsubscribes; before each send those are removed from the local list too.
 */
const SEGMENT_NAME = "Cavic Festival mailing list";
const ADDRESS = "Creative Arts and Visual Imagery Centre (CAVIC) · No. 30 Agadez Crescent, Wuse II, Abuja, Nigeria";

/** The small part of the Resend client this module uses, so tests can pass a fake. */
export type MailClient = {
  segments: Pick<Resend["segments"], "list" | "create">;
  contacts: Pick<Resend["contacts"], "create" | "update" | "remove" | "list"> & {
    segments: Pick<Resend["contacts"]["segments"], "add">;
  };
  broadcasts: Pick<Resend["broadcasts"], "create">;
  emails: Pick<Resend["emails"], "send">;
};
let override: MailClient | undefined;
/** Tests only: replace the Resend client. */
export function useMailClient(client: MailClient | undefined) {
  override = client;
}
async function client(): Promise<MailClient> {
  if (override) return override;
  if (!(await emailReady()))
    throw new HttpError("Email sending is not set up yet. See Setup in the dashboard.", 503);
  return new Resend(process.env.RESEND_API_KEY);
}
export const newsletterReady = async () => Boolean(override) || (await emailReady());
const sender = async () => process.env.NEWSLETTER_FROM || (await emailSender());
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
function check<T>(result: { data: T | null; error: { message: string } | null }, what: string): T {
  if (result.error || !result.data) throw new HttpError(`Resend could not ${what}: ${result.error?.message || "no response"}.`, 502);
  return result.data;
}

async function setting(key: string) {
  const row = await db().prepare("SELECT value FROM settings WHERE key=?").get(key);
  return row ? String(row.value) : "";
}
async function saveSetting(key: string, value: string) {
  await db().prepare("INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(key, value);
}
/** The Resend segment for the mailing list: RESEND_SEGMENT_ID, a remembered one, or found/created by name. */
async function segmentId(mail: MailClient) {
  const fixed = process.env.RESEND_SEGMENT_ID || (await setting("resend_segment_id"));
  if (fixed) return fixed;
  const existing = check(await mail.segments.list(), "list segments").data.find((s) => s.name === SEGMENT_NAME);
  const id = existing?.id || check(await mail.segments.create({ name: SEGMENT_NAME }), "create the mailing-list segment").id;
  await saveSetting("resend_segment_id", id);
  return id;
}

/** Adds (or re-adds after a fresh sign-up) one address to the Resend segment. */
export async function syncContact(email: string, mailClient?: MailClient) {
  const mail = mailClient ?? (await client());
  const segment = await segmentId(mail);
  const row = await db().prepare("SELECT name FROM subscribers WHERE email=?").get(email);
  const [firstName, ...rest] = String(row?.name || "").trim().split(/\s+/);
  const names = firstName ? { firstName, ...(rest.length ? { lastName: rest.join(" ") } : {}) } : {};
  const created = await mail.contacts.create({ email, unsubscribed: false, ...names, segments: [{ id: segment }] });
  if (created.error) {
    // Already a contact: they signed up again on the website, so subscribe them and add them to the segment.
    check(await mail.contacts.update({ email, unsubscribed: false }), "update the contact");
    const added = await mail.contacts.segments.add({ email, segmentId: segment });
    if (added.error && !/already/i.test(added.error.message)) check(added, "add the contact to the segment");
  }
  await db().prepare("UPDATE subscribers SET synced_at=? WHERE email=?").run(Date.now(), email);
}
/** Best effort, for sign-ups: never makes the website form fail. */
export async function trySyncContact(email: string) {
  if (!(await newsletterReady())) return;
  try {
    await syncContact(email);
  } catch (error) {
    console.error("Mailing list sync failed", error instanceof Error ? error.message : error);
  }
}
/** Removes an address from Resend too, when an organiser removes it from the list. */
export async function forgetContact(email: string) {
  if (!(await newsletterReady())) return;
  try {
    const mail = await client();
    await mail.contacts.remove({ email });
  } catch (error) {
    console.error("Mailing list removal failed", error instanceof Error ? error.message : error);
  }
}

/**
 * Brings the two lists together before a send: people who unsubscribed through
 * Resend leave the local list, and local sign-ups not yet in Resend are added.
 */
export async function syncList(mailClient?: MailClient, deadline = Date.now() + 40000) {
  const mail = mailClient ?? (await client());
  const segment = await segmentId(mail);
  const unsubscribed: string[] = [];
  let after: string | undefined;
  for (;;) {
    const page = check(await mail.contacts.list({ segmentId: segment, limit: 100, ...(after ? { after } : {}) }), "list contacts");
    for (const c of page.data) if (c.unsubscribed) unsubscribed.push(c.email.toLowerCase());
    if (!page.has_more || !page.data.length) break;
    after = page.data[page.data.length - 1].id;
  }
  for (const email of unsubscribed) await db().prepare("DELETE FROM subscribers WHERE email=?").run(email);
  const pending = (await db().prepare("SELECT email FROM subscribers WHERE synced_at=0 AND newsletter=1 ORDER BY created_at").all()).map((r) => String(r.email));
  let copied = 0;
  for (const email of pending) {
    if (Date.now() > deadline) break;
    await syncContact(email, mail);
    copied++;
    await pause(200); // stay well inside Resend's request rate limit
  }
  return { unsubscribed: unsubscribed.length, remaining: pending.length - copied };
}

/** One step of copying the list to Resend, for the dashboard's progress display. */
export async function prepareList() {
  return syncList(await client(), Date.now() + 40000);
}

export const newsletterSchema = z.object({
  subject: z.string().trim().min(3, "Write a subject.").max(150),
  body: z.string().trim().min(10, "Write the message.").max(20000),
  buttonLabel: z.string().trim().max(60).default(""),
  buttonLink: z
    .string()
    .trim()
    .max(500)
    .default("")
    .refine((v) => v === "" || /^https:\/\/\S+$/.test(v), "The button link must start with https://"),
});
export type NewsletterInput = z.infer<typeof newsletterSchema>;

const escape = (value: string) =>
  value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const linkify = (html: string) =>
  html.replace(/https:\/\/[^\s<]+[^\s<.,;:!?)]/g, (url) => `<a href="${url}" style="color:#C2410C">${url}</a>`);

/** The newsletter email: the organiser's text in the festival's colours, with an unsubscribe link. */
export function renderNewsletter(input: NewsletterInput, unsubscribe = "{{{RESEND_UNSUBSCRIBE_URL}}}") {
  const paragraphs = input.body
    .split(/\n\s*\n/)
    .map((p) => `<p style="margin:0 0 16px;font-size:16px;line-height:1.6;color:#1F2A44">${linkify(escape(p.trim())).replace(/\n/g, "<br>")}</p>`)
    .join("");
  const button =
    input.buttonLabel && input.buttonLink
      ? `<p style="margin:24px 0"><a href="${escape(input.buttonLink)}" style="display:inline-block;background:#C2410C;color:#ffffff;text-decoration:none;font-weight:600;padding:14px 24px;border-radius:999px">${escape(input.buttonLabel)}</a></p>`
      : "";
  const html = `<!doctype html><html><body style="margin:0;background:#F4F6FA;font-family:Helvetica,Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F4F6FA;padding:24px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:16px;overflow:hidden">
<tr><td style="background:#0E1B3D;padding:24px 32px;color:#ffffff;font-size:15px;letter-spacing:4px;font-weight:700">CAVIC FESTIVAL<div style="font-size:11px;letter-spacing:2px;font-weight:400;color:#E3C77E;margin-top:4px">OF CREATIVITY AND TECHNOLOGY</div></td></tr>
<tr><td style="padding:32px">
<h1 style="margin:0 0 20px;font-family:Georgia,serif;font-weight:400;font-size:28px;line-height:1.2;color:#0E1B3D">${escape(input.subject)}</h1>
${paragraphs}${button}
</td></tr>
<tr><td style="padding:20px 32px;border-top:1px solid #E2E6EE;font-size:12px;line-height:1.6;color:#5A6478">
You are receiving this because you signed up for festival news at <a href="https://www.cavicfestival.africa" style="color:#5A6478">cavicfestival.africa</a>.
<a href="${unsubscribe}" style="color:#5A6478">Unsubscribe</a>.<br>${escape(ADDRESS)}
</td></tr></table></td></tr></table></body></html>`;
  const text = `${input.subject}\n\n${input.body}\n${input.buttonLabel && input.buttonLink ? `\n${input.buttonLabel}: ${input.buttonLink}\n` : ""}\n--\nYou are receiving this because you signed up for festival news at cavicfestival.africa.\nUnsubscribe: ${unsubscribe}\n${ADDRESS}`;
  return { html, text };
}

/** Sends one copy to the organiser, so they can check it before everyone gets it. */
export async function sendTest(input: unknown, to: string, mailClient?: MailClient) {
  const mail = mailClient ?? (await client());
  const data = newsletterSchema.parse(input);
  const { html, text } = renderNewsletter(data, "https://www.cavicfestival.africa/festival-2027.html#updates");
  check(
    await mail.emails.send({
      from: await sender(),
      to: [to],
      replyTo: "submissions@cavicfestival.africa",
      subject: `[Test] ${data.subject}`,
      html,
      text,
    }),
    "send the test email",
  );
}

/** Sends the newsletter to everyone on the list as a Resend Broadcast. */
export async function sendNewsletter(input: unknown, actor: string, mailClient?: MailClient) {
  const mail = mailClient ?? (await client());
  const data = newsletterSchema.parse(input);
  const sync = await syncList(mail);
  if (sync.remaining > 0)
    throw new HttpError(
      `Still copying ${sync.remaining} sign-ups to Resend. Nothing was sent; press Send again to continue.`,
      409,
    );
  const recipients = Number(
    ((await db().prepare("SELECT COUNT(*) AS n FROM subscribers WHERE newsletter=1").get()) as unknown as { n: number }).n,
  );
  if (!recipients) throw new HttpError("The mailing list is empty.");
  const { html, text } = renderNewsletter(data);
  const id = randomUUID();
  const broadcast = check(
    await mail.broadcasts.create(
      {
        segmentId: await segmentId(mail),
        from: await sender(),
        replyTo: "submissions@cavicfestival.africa",
        subject: data.subject,
        html,
        text,
        name: `${data.subject} (${new Date().toISOString().slice(0, 10)})`,
        send: true,
      },
    ),
    "send the newsletter",
  );
  await db()
    .prepare("INSERT INTO newsletters (id,subject,body,sent_at,sent_by,recipients,broadcast_id) VALUES (?,?,?,?,?,?,?)")
    .run(id, data.subject, data.body, Date.now(), actor, recipients, broadcast.id);
  await audit(actor, "send_newsletter", { newsletter: id, recipients, unsubscribedSinceLast: sync.unsubscribed });
  return { recipients, unsubscribed: sync.unsubscribed };
}

export type Newsletter = { id: string; subject: string; sent_at: number; sent_by: string; recipients: number };
export async function newsletters() {
  return (await db()
    .prepare("SELECT id,subject,sent_at,sent_by,recipients FROM newsletters ORDER BY sent_at DESC LIMIT 50")
    .all()).map((row) => ({ ...row })) as unknown as Newsletter[];
}
