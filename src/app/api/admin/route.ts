import {
  dashboardData,
  savePromo,
  saveEvent,
  saveStaff,
} from "@/lib/ticketing/admin";
import { checkIn, createComp } from "@/lib/ticketing/orders";
import { deliverTickets } from "@/lib/ticketing/email";
import {
  cancelOrder,
  refundOrder,
  verifyPayment,
} from "@/lib/ticketing/paystack";
import {
  failure,
  readJson,
  requireRole,
  sameOrigin,
  HttpError,
} from "@/lib/ticketing/http";
import { z } from "zod";
import { importSubscribers, removeSubscriber } from "@/lib/ticketing/subscribers";
import { prepareList, sendNewsletter, sendTest } from "@/lib/ticketing/newsletter";
import { addEmailDomain, emailSetup, saveEmailSender, verifyEmailDomain } from "@/lib/ticketing/email-setup";
export const runtime = "nodejs";
// Sending a newsletter first copies any new sign-ups to Resend.
export const maxDuration = 60;
export async function GET() {
  try {
    const user = await requireRole("door");
    return Response.json(await dashboardData(user), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return failure(error);
  }
}
const orderId = (data: { id?: unknown }) => z.string().uuid().parse(data.id);
export async function POST(request: Request) {
  try {
    sameOrigin(request);
    // Every action needs a signed-in organiser; checking first means only they can send the
    // larger bodies that contact imports need.
    const signedIn = await requireRole("door");
    const data = await readJson(request, signedIn.role === "admin" ? 3_000_000 : 50000);
    // Door staff: check-in only.
    if (data.action === "checkin") {
      await requireRole("door");
      const input = z
        .object({
          token: z.string().min(1).max(500),
          eventId: z.string().max(100),
        })
        .parse(data);
      return Response.json(await checkIn(input.token, input.eventId));
    }
    // Managers: orders, guest tickets and promo codes.
    if (data.action === "verify_order" || data.action === "resend_email") {
      await requireRole("manager");
      const id = orderId(data);
      if (data.action === "verify_order") await verifyPayment(id);
      await deliverTickets(id);
      return Response.json({ ok: true });
    }
    if (data.action === "create_comp") {
      const user = await requireRole("manager");
      const id = await createComp(data.comp, user.email);
      await deliverTickets(id);
      return Response.json({ id });
    }
    if (data.action === "save_promo") {
      const user = await requireRole("manager");
      return Response.json({ id: await savePromo(data.promo, user.email) });
    }
    if (data.action === "remove_subscriber") {
      const user = await requireRole("manager");
      await removeSubscriber(String(data.email || ""), user.email);
      return Response.json({ ok: true });
    }
    // Admins: events, money and accounts.
    if (data.action === "save_event") {
      const user = await requireRole("admin");
      return Response.json({ id: await saveEvent(data.event, user.email) });
    }
    if (data.action === "refund_order") {
      const user = await requireRole("admin");
      await refundOrder(orderId(data), user.email);
      return Response.json({ ok: true });
    }
    if (data.action === "cancel_order") {
      const user = await requireRole("admin");
      const reason = z.string().trim().max(200).default("").parse(data.reason);
      await cancelOrder(orderId(data), user.email, reason);
      return Response.json({ ok: true });
    }
    if (data.action === "send_test_newsletter") {
      const user = await requireRole("admin");
      await sendTest(data.newsletter, user.email);
      return Response.json({ ok: true, to: user.email });
    }
    if (data.action === "email_setup") {
      await requireRole("admin");
      return Response.json(await emailSetup());
    }
    if (data.action === "verify_email_domain") {
      const user = await requireRole("admin");
      return Response.json(await verifyEmailDomain(data, user.email));
    }
    if (data.action === "add_email_domain") {
      const user = await requireRole("admin");
      return Response.json(await addEmailDomain(data, user.email));
    }
    if (data.action === "save_email_sender") {
      const user = await requireRole("admin");
      return Response.json(await saveEmailSender(data, user.email));
    }
    if (data.action === "import_subscribers") {
      const user = await requireRole("admin");
      return Response.json(await importSubscribers(String(data.text || ""), user.email));
    }
    if (data.action === "prepare_newsletter_list") {
      await requireRole("admin");
      return Response.json(await prepareList());
    }
    if (data.action === "send_newsletter") {
      const user = await requireRole("admin");
      return Response.json(await sendNewsletter(data.newsletter, user.email));
    }
    if (data.action === "save_staff") {
      const user = await requireRole("admin");
      return Response.json({ id: await saveStaff(data.staff, user.email) });
    }
    throw new HttpError("Unknown action.");
  } catch (error) {
    return failure(error);
  }
}
