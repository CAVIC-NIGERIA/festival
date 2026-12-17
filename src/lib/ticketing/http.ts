import { cookies } from "next/headers";
import { ZodError } from "zod";
import { appUrl, readSession } from "./security";
import { db } from "./db";
import type { Role } from "./types";

export class HttpError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}
export type User = { id: string; email: string; name: string; role: Role };
const rank: Record<Role, number> = { door: 1, manager: 2, admin: 3 };
/** Who is signed in, or undefined. Staff are looked up so removed accounts lose access at once. */
export async function currentUser(): Promise<User | undefined> {
  const session = readSession((await cookies()).get("cavic_session")?.value);
  if (!session) return undefined;
  if (session.kind === "owner") {
    const rows = (await db()
      .prepare("SELECT key,value FROM settings WHERE key IN ('owner_session_version','owner_email')")
      .all()) as unknown as { key: string; value: string }[];
    const value = (key: string) => rows.find((r) => r.key === key)?.value;
    const email = (value("owner_email") || process.env.ADMIN_EMAIL || "").toLowerCase();
    if (!email || session.email.toLowerCase() !== email) return undefined;
    if (Number(value("owner_session_version") || 0) !== session.ov) return undefined;
    return { id: "owner", email: session.email, name: "Festival owner", role: "admin" };
  }
  const row = (await db()
    .prepare("SELECT id,email,name,role,active,session_version FROM staff WHERE id=?")
    .get(session.sid)) as unknown as
    | (User & { active: number; session_version: number })
    | undefined;
  if (!row || !row.active || row.session_version !== session.v) return undefined;
  return { id: row.id, email: row.email, name: row.name, role: row.role };
}
export const allows = (user: Pick<User, "role">, needed: Role) =>
  rank[user.role] >= rank[needed];
export async function requireRole(needed: Role) {
  const user = await currentUser();
  if (!user) throw new HttpError("Please sign in.", 401);
  if (!allows(user, needed))
    throw new HttpError("Your account doesn’t have access to this.", 403);
  return user;
}
/** Kept for existing callers: full organiser access. */
export async function requireAdmin() {
  return requireRole("admin");
}
export function sameOrigin(request: Request) {
  if (request.headers.get("origin") !== appUrl())
    throw new HttpError("Request origin not allowed.", 403);
}
export async function readJson(request: Request, maxLength = 50000) {
  const text = await request.text();
  if (text.length > maxLength) throw new HttpError("Request is too large.", 413);
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError("Invalid request body.");
  }
}
export function failure(error: unknown) {
  if (error instanceof ZodError)
    return Response.json(
      { error: error.issues[0]?.message || "Check the form fields." },
      { status: 400 },
    );
  if (error instanceof HttpError)
    return Response.json({ error: error.message }, { status: error.status });
  if (
    error instanceof Error &&
    !/SQLITE|LIBSQL|TURSO|DATABASE|constraint|AUTH_SECRET|TICKET_SECRET|APP_URL/i.test(
      error.message,
    )
  )
    return Response.json({ error: error.message }, { status: 400 });
  return Response.json(
    {
      error:
        "Something went wrong. Please check your configuration and try again.",
    },
    { status: 500 },
  );
}
