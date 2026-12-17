import { cookies } from "next/headers";
import { z } from "zod";
import { failure, readJson, sameOrigin, HttpError } from "@/lib/ticketing/http";
import {
  appUrl,
  makeSession,
  staffPasswordMatches,
} from "@/lib/ticketing/security";
import { ownerEmail, ownerPasswordOk, ownerSessionVersion } from "@/lib/ticketing/owner-recovery";
import { db, rateLimit } from "@/lib/ticketing/db";
export const runtime = "nodejs";
export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const data = z
      .object({
        email: z.string().email().max(200),
        password: z.string().max(256),
      })
      .parse(await readJson(request));
    const email = data.email.toLowerCase();
    // Limit guesses per account and per network, so one person (or an
    // attacker) cannot lock the whole door team out on festival morning.
    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
    await rateLimit(`admin-login:${email}`, 10, 15 * 60000);
    await rateLimit(`admin-login-ip:${ip}`, 30, 15 * 60000);
    let session: string | undefined;
    const owner = await ownerEmail();
    if (owner && email === owner) {
      if (await ownerPasswordOk(data.password))
        session = makeSession(undefined, await ownerSessionVersion(), owner);
    } else {
      const staff = (await db()
        .prepare(
          "SELECT id,password_hash,active,session_version FROM staff WHERE email=?",
        )
        .get(email)) as unknown as
        | { id: string; password_hash: string; active: number; session_version: number }
        | undefined;
      if (staff?.active && staffPasswordMatches(data.password, staff.password_hash))
        session = makeSession(staff);
    }
    if (!session) throw new HttpError("Email or password is incorrect.", 401);
    (await cookies()).set("cavic_session", session, {
      httpOnly: true,
      secure: new URL(appUrl()).protocol === "https:",
      sameSite: "lax",
      path: "/",
      maxAge: 12 * 3600,
    });
    return Response.json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
export async function DELETE(request: Request) {
  try {
    sameOrigin(request);
    (await cookies()).delete("cavic_session");
    return Response.json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
