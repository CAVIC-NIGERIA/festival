import { cookies } from "next/headers";
import { z } from "zod";
import { failure, readJson, sameOrigin } from "@/lib/ticketing/http";
import { appUrl, makeSession } from "@/lib/ticketing/security";
import { recoverOwner } from "@/lib/ticketing/owner-recovery";
export const runtime = "nodejs";
/** Sets a new owner password with a one-time recovery code, then signs the owner in. */
export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const data = z
      .object({ code: z.string().min(1).max(200), password: z.string().max(256) })
      .parse(await readJson(request, 2000));
    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
    const { email, version } = await recoverOwner(data.code, data.password, ip);
    (await cookies()).set("cavic_session", makeSession(undefined, version), {
      httpOnly: true,
      secure: new URL(appUrl()).protocol === "https:",
      sameSite: "lax",
      path: "/",
      maxAge: 12 * 3600,
    });
    return Response.json({ ok: true, email });
  } catch (error) {
    return failure(error);
  }
}
