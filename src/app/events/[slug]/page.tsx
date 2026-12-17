import { notFound, redirect } from "next/navigation";
import { events } from "@/lib/ticketing/db";
import { paymentsReady } from "@/lib/ticketing/paystack";
import { emailReady } from "@/lib/ticketing/email";
import { editionPages, eventDate } from "@/lib/ticketing/types";
import { Checkout } from "@/components/ticketing/checkout";
import { currentUser } from "@/lib/ticketing/http";
export const dynamic = "force-dynamic";
export default async function EventPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const event = (await events()).find((e) => e.slug === slug);
  if (!event) notFound();
  if (editionPages[event.id]) redirect(editionPages[event.id]);
  if (event.status !== "published" && !(await currentUser())) notFound();
  return (
    <div className="cavic-ticketing extra-event">
      <section>
        <span className="eyebrow">CAVIC / {event.category}</span>
        <h1>{event.name}</h1>
        <p>{event.description}</p>
        <p>
          {eventDate(event.starts_at, event.ends_at)} · {event.venue} ·{" "}
          {event.city}
        </p>
        {event.status !== "published" && (
          <p className="notice">Organiser preview · ticket sales are closed.</p>
        )}
      </section>
      <Checkout
        event={event}
        ready={paymentsReady()}
        deliveryReady={await emailReady()}
      />
    </div>
  );
}
