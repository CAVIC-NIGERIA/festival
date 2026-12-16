import { z } from "zod";
import { audit, db } from "./db";
import { forgetContact } from "./newsletter";

/** The festival mailing list: people who asked for news from the website. */
export type Subscriber = { email: string; source: string; created_at: number };

export const subscribeSchema = z.object({
  email: z.string().trim().email("Enter a valid email address.").max(200).transform((s) => s.toLowerCase()),
  source: z.string().trim().max(40).regex(/^[a-z0-9-]*$/).default("website"),
});

/** Adds an email to the list. Signing up twice is harmless and keeps the first date. */
export async function subscribe(input: unknown) {
  const data = subscribeSchema.parse(input);
  await db()
    .prepare("INSERT INTO subscribers (email,source,created_at) VALUES (?,?,?) ON CONFLICT(email) DO NOTHING")
    .run(data.email, data.source || "website", Date.now());
  return data.email;
}

export async function subscribers() {
  return (await db()
    .prepare("SELECT email,source,created_at FROM subscribers ORDER BY created_at DESC")
    .all()).map((row) => ({ ...row })) as unknown as Subscriber[];
}

/** Removes someone completely, for example when they ask to unsubscribe. */
export async function removeSubscriber(email: string, actor: string) {
  const address = z.string().email().max(200).parse(email).toLowerCase();
  await db().prepare("DELETE FROM subscribers WHERE email=?").run(address);
  await forgetContact(address);
  await audit(actor, "remove_subscriber", { email: address });
}
