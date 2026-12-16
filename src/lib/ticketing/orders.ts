import {
  atomic,
  db,
  eventById,
  orderByReference,
  orderTickets,
  randomUUID,
  ticketTypes,
  seed,
  audit,
} from "./db";
import { checkoutSchema, compSchema, quoteSchema } from "./validation";
import {
  bookingOpen,
  dayLabel,
  everyDayPass,
  lagosDay,
  type Event,
  type Order,
  type PromoCode,
  type TicketType,
} from "./types";
import { parseQrToken } from "./security";

/** Promo codes count as used by paid orders, comps and live checkout holds. */
async function promoFor(event: Event, code: string) {
  if (!code) return undefined;
  const promo = (await db()
    .prepare(
      `SELECT p.*, (SELECT COUNT(*) FROM orders o WHERE o.event_id=p.event_id AND o.promo_code=p.code
        AND (o.status IN ('paid','review') OR (o.status='pending' AND o.expires_at>?))) AS used
       FROM promo_codes p WHERE p.event_id=? AND p.code=?`,
    )
    .get(Date.now(), event.id, code)) as unknown as PromoCode | undefined;
  if (!promo || !promo.active) throw new Error("That promo code isn’t valid.");
  if (promo.expires_at && Date.parse(promo.expires_at) <= Date.now())
    throw new Error("That promo code has expired.");
  if (promo.max_uses > 0 && promo.used >= promo.max_uses)
    throw new Error("That promo code has been fully used.");
  return promo;
}
/** The one place prices are calculated: early bird first, then any promo code. */
async function priceOrder(
  event: Event,
  ticket: TicketType,
  quantity: number,
  code: string,
) {
  const unit = ticket.current_price;
  const subtotal = unit * quantity;
  const promo = await promoFor(event, code);
  const discount = promo
    ? Math.round((subtotal * promo.percent) / 100 / 100) * 100
    : 0;
  const total = subtotal - discount;
  if (total < 10000)
    throw new Error(
      "This discount brings the total below ₦100. Please contact the organiser.",
    );
  return {
    listUnit: ticket.price,
    unit,
    subtotal,
    discount,
    total,
    promoCode: promo?.code || "",
    promoPercent: promo?.percent || 0,
  };
}
function openTicket(event: Event | undefined, ticketTypeId: string) {
  if (
    !event ||
    event.status !== "published" ||
    event.is_sample ||
    !bookingOpen(event)
  )
    throw new Error("This event is not open for booking.");
  const ticket = event.tickets.find((t) => t.id === ticketTypeId && t.active);
  if (!ticket || ticket.price <= 0)
    throw new Error("That ticket is not on sale.");
  return ticket;
}
/** Price preview for checkout; the order itself is priced again on the server. */
export async function quote(input: unknown) {
  const data = quoteSchema.parse(input);
  await seed();
  const event = await eventById(data.eventId);
  const ticket = openTicket(event, data.ticketTypeId);
  return priceOrder(event!, ticket, data.quantity, data.promoCode);
}
export async function createOrder(input: unknown) {
  const data = checkoutSchema.parse(input);
  await seed();
  return await atomic(async () => {
    const event = await eventById(data.eventId);
    if (
      !event ||
      event.status !== "published" ||
      event.is_sample ||
      !bookingOpen(event)
    )
      throw new Error("This event is not open for booking.");
    const ticket = event.tickets.find(
      (t) => t.id === data.ticketTypeId && t.active,
    );
    if (!ticket || ticket.price <= 0 || ticket.available < data.quantity)
      throw new Error(
        "There aren’t enough tickets available. Please choose a lower quantity.",
      );
    const price = await priceOrder(event, ticket, data.quantity, data.promoCode);
    const answers: { label: string; value: string | boolean }[] = [];
    for (const field of event.fields) {
      const value = data.answers[field.id];
      if (
        field.required &&
        (value === undefined || value === "" || value === false)
      )
        throw new Error(`${field.label} is required.`);
      if (value !== undefined) {
        if ((field.type === "checkbox") !== (typeof value === "boolean"))
          throw new Error(`Invalid answer for ${field.label}.`);
        if (
          field.type === "select" &&
          value !== "" &&
          !field.options.includes(value as string)
        )
          throw new Error(`Choose an option for ${field.label}.`);
        answers.push({ label: field.label, value });
      }
    }
    const id = randomUUID();
    const reference = `cavic-${randomUUID()}`;
    const now = Date.now();
    const snapshot = {
      eventName: event.name,
      venue: event.venue,
      city: event.city,
      startsAt: event.starts_at,
      endsAt: event.ends_at,
      ticketName: ticket.name,
      unitPrice: price.unit,
      listPrice: price.listUnit,
      validOn: ticket.valid_on,
    };
    await db()
      .prepare(
        `INSERT INTO orders (id,reference,event_id,ticket_type_id,name,email,quantity,amount,currency,answers,snapshot,created_at,expires_at,promo_code,discount) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(
        id,
        reference,
        event.id,
        ticket.id,
        data.name,
        data.email,
        data.quantity,
        price.total,
        "NGN",
        JSON.stringify(answers),
        JSON.stringify(snapshot),
        now,
        now + 30 * 60000,
        price.promoCode,
        price.discount,
      );
    return (await db()
      .prepare("SELECT * FROM orders WHERE id=?")
      .get(id)) as unknown as Order;
  });
}
/**
 * Complimentary tickets for guests, press and partners. They use the same
 * inventory and QR tickets as sales, but are kept out of revenue figures.
 * The amount records the ticket value; nothing is charged.
 */
export async function createComp(input: unknown, actor: string) {
  const data = compSchema.parse(input);
  await seed();
  return await atomic(async () => {
    const event = await eventById(data.eventId);
    if (!event || event.status === "archived")
      throw new Error("Choose an event that is not archived.");
    const ticket = event.tickets.find((t) => t.id === data.ticketTypeId);
    if (!ticket || ticket.available < data.quantity)
      throw new Error("There aren’t enough tickets left for that pass.");
    const id = randomUUID();
    const now = Date.now();
    await db()
      .prepare(
        `INSERT INTO orders (id,reference,event_id,ticket_type_id,name,email,quantity,amount,currency,status,answers,snapshot,created_at,expires_at,paid_at,source,note)
         VALUES (?,?,?,?,?,?,?,?,?,'paid',?,?,?,?,?,'comp',?)`,
      )
      .run(
        id,
        `comp-${randomUUID()}`,
        event.id,
        ticket.id,
        data.name,
        data.email,
        data.quantity,
        Math.max(1, ticket.price * data.quantity),
        "NGN",
        "[]",
        JSON.stringify({
          eventName: event.name,
          venue: event.venue,
          city: event.city,
          startsAt: event.starts_at,
          endsAt: event.ends_at,
          ticketName: ticket.name,
          unitPrice: 0,
          listPrice: ticket.price,
          validOn: ticket.valid_on,
        }),
        now,
        now,
        now,
        data.note,
      );
    const insert = db().prepare(
      "INSERT INTO tickets (id,order_id,event_id,ordinal) VALUES (?,?,?,?)",
    );
    for (let i = 1; i <= data.quantity; i++)
      await insert.run(randomUUID(), id, event.id, i);
    await audit(actor, "comp_tickets", {
      order: id,
      email: data.email,
      ticket: ticket.name,
      quantity: data.quantity,
    });
    return id;
  });
}
export type Payment = {
  reference: string;
  status: string;
  amount: number;
  currency: string;
  domain: string;
  customer: { email: string };
  paid_at?: string;
};
export async function fulfillPayment(payment: Payment) {
  return await atomic(async () => {
    const order = await orderByReference(payment.reference);
    if (!order) throw new Error("Order not found.");
    if (
      payment.domain !== "live" ||
      payment.amount !== order.amount ||
      payment.currency !== order.currency ||
      payment.customer.email.toLowerCase() !== order.email
    )
      throw new Error("Payment details do not match the order.");
    if (payment.status === "reversed") {
      await db()
        .prepare("UPDATE orders SET status='reversed' WHERE id=?")
        .run(order.id);
      await db()
        .prepare("UPDATE tickets SET voided=1 WHERE order_id=?")
        .run(order.id);
      return order.id;
    }
    if (payment.status !== "success") return order.id;
    if (
      order.status === "paid" ||
      order.status === "review" ||
      order.status === "reversed"
    )
      return order.id;
    const type = (await ticketTypes(order.event_id)).find(
      (t) => t.id === order.ticket_type_id,
    )!;
    const ownHold =
      order.status === "pending" && order.expires_at > Date.now()
        ? order.quantity
        : 0;
    if (type.available + ownHold < order.quantity) {
      await db()
        .prepare("UPDATE orders SET status='review',paid_at=? WHERE id=?")
        .run(Date.now(), order.id);
      return order.id;
    }
    await db()
      .prepare("UPDATE orders SET status='paid',paid_at=? WHERE id=?")
      .run(Date.now(), order.id);
    const insert = db().prepare(
      "INSERT INTO tickets (id,order_id,event_id,ordinal) VALUES (?,?,?,?)",
    );
    for (let i = 1; i <= order.quantity; i++)
      await insert.run(randomUUID(), order.id, order.event_id, i);
    return order.id;
  });
}
export async function checkIn(token: string, selectedEventId: string) {
  const parsed = parseQrToken(token);
  if (parsed.eventId !== selectedEventId)
    throw new Error("This ticket is for a different event.");
  return await atomic(async () => {
    const ticket = (await db()
      .prepare(
        `SELECT t.*,o.name,o.status,o.snapshot FROM tickets t JOIN orders o ON o.id=t.order_id WHERE t.id=? AND t.event_id=?`,
      )
      .get(parsed.id, parsed.eventId)) as unknown as
      | {
          name: string;
          status: string;
          snapshot: string;
          checked_in_at: number | null;
          voided: number;
        }
      | undefined;
    if (!ticket || ticket.voided || ticket.status !== "paid")
      throw new Error("This ticket is not valid for entry.");
    const snapshot = JSON.parse(ticket.snapshot) as {
      validOn?: string;
      startsAt?: string;
      endsAt?: string;
    };
    const validOn = snapshot.validOn;
    if (validOn && validOn !== lagosDay())
      throw new Error(
        `This day pass is for ${dayLabel(validOn)}, not today.`,
      );
    // A pass for every day of a multi-day event (such as the 2027 VIP pass)
    // admits once per festival day; every other ticket admits once.
    const previous = ticket.checked_in_at;
    if (
      previous &&
      (!everyDayPass(snapshot) || lagosDay(previous) === lagosDay())
    )
      throw new Error(
        `Already checked in${everyDayPass(snapshot) ? " today" : ""} at ${new Date(previous).toLocaleTimeString("en-NG", { timeZone: "Africa/Lagos" })}.`,
      );
    const claimed = await db()
      .prepare(
        "UPDATE tickets SET checked_in_at=? WHERE id=? AND checked_in_at IS ?",
      )
      .run(Date.now(), parsed.id, previous);
    if (!claimed.changes) throw new Error("Already checked in.");
    return {
      name: ticket.name,
      ticketName: JSON.parse(ticket.snapshot).ticketName,
    };
  });
}
export { orderTickets };
