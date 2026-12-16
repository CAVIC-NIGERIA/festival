import { z } from "zod";
import { audit, atomic, db } from "./db";
import { forgetContact } from "./newsletter";

/**
 * The festival mailing list: people who asked for news on the website, and
 * contacts imported from earlier CAVIC event forms. `newsletter` is 0 for
 * people who said no to updates; they are kept but never emailed.
 */
export type Subscriber = {
  email: string;
  name: string;
  phone: string;
  source: string;
  created_at: number;
  newsletter: number;
};

export const subscribeSchema = z.object({
  email: z.string().trim().email("Enter a valid email address.").max(200).transform((s) => s.toLowerCase()),
  source: z.string().trim().max(40).regex(/^[a-z0-9-]*$/).default("website"),
});

/** Adds an email from the website form. Signing up again turns newsletters back on. */
export async function subscribe(input: unknown) {
  const data = subscribeSchema.parse(input);
  await db()
    .prepare(
      "INSERT INTO subscribers (email,source,created_at,newsletter) VALUES (?,?,?,1) ON CONFLICT(email) DO UPDATE SET newsletter=1",
    )
    .run(data.email, data.source || "website", Date.now());
  return data.email;
}

export async function subscribers() {
  return (await db()
    .prepare("SELECT email,name,phone,source,created_at,newsletter FROM subscribers ORDER BY created_at DESC")
    .all()).map((row) => ({ ...row })) as unknown as Subscriber[];
}

/** Removes someone completely, for example when they ask to unsubscribe. */
export async function removeSubscriber(email: string, actor: string) {
  const address = z.string().email().max(200).parse(email).toLowerCase();
  await db().prepare("DELETE FROM subscribers WHERE email=?").run(address);
  await forgetContact(address);
  await audit(actor, "remove_subscriber", { email: address });
}

const importRow = z.object({
  email: z.string().trim().toLowerCase().email().max(200),
  name: z.string().trim().max(120).default(""),
  phone: z.string().trim().max(40).default(""),
  source: z.string().trim().max(60).default("import"),
  signed_up: z.string().trim().max(30).default(""),
  newsletter: z.string().trim().max(10).default("yes"),
});

/** Splits a pasted spreadsheet (tab-separated) or CSV into rows of cells. */
export function parseTable(text: string) {
  const lines = text.replace(/\r\n?/g, "\n").split("\n").filter((l) => l.trim());
  const tab = lines[0]?.includes("\t");
  const cells = (line: string) => {
    if (tab) return line.split("\t");
    const out: string[] = [];
    let cell = "";
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (quoted && c === '"' && line[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = !quoted;
      else if (c === "," && !quoted) { out.push(cell); cell = ""; }
      else cell += c;
    }
    out.push(cell);
    return out;
  };
  return lines.map(cells);
}

/**
 * Imports contacts from a pasted table with a header row. Columns (any order):
 * email (required), name, phone, source, signed_up (YYYY-MM-DD), newsletter (yes/no).
 * Existing people keep their details; blanks are filled in, and a website
 * sign-up always keeps newsletters on.
 */
export async function importSubscribers(text: string, actor: string) {
  const rows = parseTable(z.string().max(2_000_000).parse(text));
  if (rows.length < 2) throw new Error("Paste a header row and at least one contact.");
  const header = rows[0].map((h) => h.trim().toLowerCase().replace(/[\s-]+/g, "_"));
  if (!header.includes("email")) throw new Error("The first row needs an 'email' column.");
  let added = 0;
  let updated = 0;
  const skipped: number[] = [];
  await atomic(async () => {
    for (let i = 1; i < rows.length; i++) {
      const raw = Object.fromEntries(header.map((h, j) => [h, (rows[i][j] ?? "").trim()]));
      const parsed = importRow.safeParse(raw);
      if (!parsed.success) { skipped.push(i + 1); continue; }
      const r = parsed.data;
      const when = Date.parse(r.signed_up);
      const newsletter = /^(no|n|0|false)$/i.test(r.newsletter) ? 0 : 1;
      const existed = await db().prepare("SELECT 1 FROM subscribers WHERE email=?").get(r.email);
      await db()
        .prepare(
          `INSERT INTO subscribers (email,name,phone,source,created_at,newsletter) VALUES (?,?,?,?,?,?)
           ON CONFLICT(email) DO UPDATE SET
             name=CASE WHEN subscribers.name='' THEN excluded.name ELSE subscribers.name END,
             phone=CASE WHEN subscribers.phone='' THEN excluded.phone ELSE subscribers.phone END,
             newsletter=MAX(subscribers.newsletter, excluded.newsletter)`,
        )
        .run(r.email, r.name, r.phone, r.source, Number.isFinite(when) ? when : Date.now(), newsletter);
      if (existed) updated++;
      else added++;
    }
    await audit(actor, "import_subscribers", { added, updated, skipped: skipped.length });
  });
  return { added, updated, skipped: skipped.length, skippedRows: skipped.slice(0, 20) };
}
