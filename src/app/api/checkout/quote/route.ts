import { quote } from "@/lib/ticketing/orders";
import { rateLimit } from "@/lib/ticketing/db";
import { failure, readJson, sameOrigin } from "@/lib/ticketing/http";
export const runtime = "nodejs";
/** Price preview for checkout (early bird and promo codes). The order is re-priced on the server. */
export async function POST(request: Request) {
  try {
    sameOrigin(request);
    const ip = request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
    await rateLimit(`quote:${ip}`, 40, 10 * 60000);
    return Response.json(await quote(await readJson(request)));
  } catch (error) {
    return failure(error);
  }
}
