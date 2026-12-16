import { subscribe } from "@/lib/ticketing/subscribers";
import { trySyncContact } from "@/lib/ticketing/newsletter";
import { rateLimit } from "@/lib/ticketing/db";
import { failure, readJson, sameOrigin } from "@/lib/ticketing/http";
export const runtime = "nodejs";
/** Mailing-list signup from the website's "Notify me" and "Sign me up" forms. */
export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const data = await readJson(request);
    // Bots fill in the hidden "website" field; quietly accept and drop them.
    if (typeof data.website === "string" && data.website) return Response.json({ ok: true });
    const ip = request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
    await rateLimit(`subscribe:${ip}`, 10, 3600000);
    await rateLimit("subscribe-global", 300, 3600000);
    const email = await subscribe({ email: data.email, source: data.source });
    await trySyncContact(email);
    return Response.json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
