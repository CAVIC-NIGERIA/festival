import { cookies } from "next/headers";
import { z } from "zod";
import { failure, readJson, sameOrigin, HttpError } from "@/lib/ticketing/http";
import {
  makeSession,
  passwordMatches,
  staffPasswordMatches,
} from "@/lib/ticketing/security";
import { db, rateLimit } from "@/lib/ticketing/db";
export const runtime = "nodejs";
export async function POST(request: Request) {
  try {
    sameOrigin(request);
    await rateLimit("admin-login", 10, 15 * 60000);
    const data = z
      .object({
        email: z.string().email().max(200),
        password: z.string().max(256),
      })
      .parse(await readJson(request));
    const email = data.email.toLowerCase();
    let session: string | undefined;
    if (email === process.env.ADMIN_EMAIL?.toLowerCase()) {
      if (passwordMatches(data.password)) session = makeSession();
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
      secure: new URL(process.env.APP_URL!).protocol === "https:",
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
