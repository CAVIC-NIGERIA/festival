import { audit, atomic, db, rateLimit } from "./db";
import { HttpError } from "./http";
import { hashPassword, passwordMatches, staffPasswordMatches } from "./security";

/**
 * Owner password recovery without Vercel or email.
 *
 * Whoever can change this repository already controls the site, so a
 * one-time recovery code is issued by committing its scrypt hash below
 * (never the code itself) with a short expiry. The code is used once on
 * /login/reset to choose a new owner password, which is stored hashed in
 * the database and replaces ADMIN_PASSWORD from then on. A reset signs
 * every earlier owner session out.
 *
 * To issue a new code: run `npm run owner-recovery-code`, commit the
 * printed hash and expiry here, deploy, and give the code to the owner
 * privately. Set `ownerRecovery` to null when no code should be valid.
 */
export const ownerRecovery: { hash: string; expires: string } | null = {
  hash: "scrypt$CyznnFyRRgTVhcEoiPrIRw$rHmg84g52X7zE7XUooKYPw0BdlceQ7lmQ1nxdlNwa9A1lFbc3o9MHjZ022y9sLd81gmfPl7yXmQgyNXsp9eXuA",
  expires: "2026-12-18T12:47:40.183Z",
};

const PASSWORD_KEY = "owner_password_hash";
const VERSION_KEY = "owner_session_version";
const USED_KEY = "owner_recovery_used";
const EMAIL_KEY = "owner_email";

async function setting(key: string) {
  const row = await db().prepare("SELECT value FROM settings WHERE key=?").get(key);
  return row ? String(row.value) : undefined;
}
async function setSetting(key: string, value: string) {
  await db()
    .prepare(
      "INSERT INTO settings (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
    )
    .run(key, value);
}

/** The owner's sign-in email: the one chosen through recovery if there is one, otherwise ADMIN_EMAIL. */
export async function ownerEmail() {
  return ((await setting(EMAIL_KEY)) || process.env.ADMIN_EMAIL || "").toLowerCase();
}
/** The owner password: the one chosen through recovery if there is one, otherwise ADMIN_PASSWORD. */
export async function ownerPasswordOk(input: string) {
  const stored = await setting(PASSWORD_KEY);
  return stored ? staffPasswordMatches(input, stored) : passwordMatches(input);
}
export async function ownerSessionVersion() {
  return Number((await setting(VERSION_KEY)) || 0);
}
export function recoveryOpen(
  recovery: { hash: string; expires: string } | null = ownerRecovery,
  now = Date.now(),
) {
  return Boolean(recovery && Date.parse(recovery.expires) > now);
}

export async function recoverOwner(
  code: string,
  password: string,
  ip: string,
  recovery: { hash: string; expires: string } | null = ownerRecovery,
  email?: string,
) {
  // Few guesses from anyone, and very few overall: the code is long and random.
  await rateLimit(`owner-recovery-ip:${ip}`, 5, 15 * 60000);
  await rateLimit("owner-recovery", 20, 60 * 60000);
  if (!recovery || !recoveryOpen(recovery))
    throw new HttpError("There is no valid recovery code at the moment.", 400);
  if (password.length < 12 || password.length > 256)
    throw new HttpError("Choose a password of at least 12 characters.", 400);
  if (!staffPasswordMatches(code.trim(), recovery.hash))
    throw new HttpError("That recovery code is not right.", 401);
  const newEmail = (email?.trim() || (await ownerEmail())).toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(newEmail) || newEmail.length > 200)
    throw new HttpError("Enter a valid email address for the owner.", 400);
  if (await db().prepare("SELECT 1 FROM staff WHERE email=?").get(newEmail))
    throw new HttpError("A team member already uses that email. Choose another one for the owner.", 400);
  return atomic(async () => {
    if ((await setting(USED_KEY)) === recovery.hash)
      throw new HttpError("That recovery code has already been used.", 400);
    const version = Date.now();
    await setSetting(USED_KEY, recovery.hash);
    await setSetting(PASSWORD_KEY, hashPassword(password));
    await setSetting(EMAIL_KEY, newEmail);
    await setSetting(VERSION_KEY, String(version));
    await audit("owner", "owner_password_recovered", { ip, email: newEmail });
    return { email: newEmail, version };
  });
}
