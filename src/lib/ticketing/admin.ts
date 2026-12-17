import { ticketingPreview } from "./preview";
import { atomic, audit, db, eventById, events, randomUUID } from "./db";
import { eventSchema, promoSchema, staffSchema } from "./validation";
import { hashPassword, orderUrl } from "./security";
import type { User } from "./http";
import { paymentsReady } from "./paystack";
import { emailReady } from "./email";
import { subscribers as mailingList, type Subscriber } from "./subscribers";
import { newsletters as sentNewsletters, type Newsletter } from "./newsletter";
import { ownerEmail } from "./owner-recovery";
import {
  bookingOpen,
  type Order,
  type PromoCode,
  type StaffMember,
} from "./types";

export async function dashboardData(user: User) {
  const list = await events();
  const setup = {
    payments: paymentsReady(),
    email: await emailReady(),
    preview: ticketingPreview,
    database: ticketingPreview ? "Temporary preview database" : Boolean(
      process.env.TURSO_DATABASE_URL || process.env.DATABASE_URL,
    )
      ? "Hosted database"
      : "Local development database",
  };
  const me = { name: user.name, email: user.email, role: user.role };
  // Door staff only need the events to scan tickets for.
  if (user.role === "door")
    return {
      me,
      events: list,
      orders: [] as (Order & { url: string })[],
      promos: [] as PromoCode[],
      staff: [] as StaffMember[],
      subscribers: [] as Subscriber[],
      newsletters: [] as Newsletter[],
      stats: { revenue: 0, tickets: 0, comps: 0, reviews: 0, checkedIn: 0 },
      setup,
    };
  const orders = (
    (await db()
      .prepare("SELECT * FROM orders ORDER BY created_at DESC LIMIT 250")
      .all()) as unknown as Order[]
  ).map((o) => ({ ...o, url: orderUrl(o.id) }));
  const totals = (await db()
    .prepare(
      `SELECT COALESCE(SUM(CASE WHEN status='paid' AND source='online' THEN amount ELSE 0 END),0) AS revenue,
    COALESCE(SUM(CASE WHEN status='paid' AND source='online' THEN quantity ELSE 0 END),0) AS tickets,
    COALESCE(SUM(CASE WHEN status='paid' AND source='comp' THEN quantity ELSE 0 END),0) AS comps,
    SUM(CASE WHEN status='review' THEN 1 ELSE 0 END) AS reviews FROM orders`,
    )
    .get()) as unknown as {
    revenue: number;
    tickets: number;
    comps: number;
    reviews: number;
  };
  const promos = (await db()
    .prepare(
      `SELECT p.*, (SELECT COUNT(*) FROM orders o WHERE o.event_id=p.event_id AND o.promo_code=p.code AND o.status IN ('paid','review')) AS used
       FROM promo_codes p ORDER BY p.created_at DESC`,
    )
    .all()).map((row) => ({ ...row })) as unknown as PromoCode[];
  const staff =
    user.role === "admin"
      ? ((await db()
          .prepare(
            "SELECT id,email,name,role,active,created_at FROM staff ORDER BY created_at",
          )
          .all()).map((row) => ({ ...row })) as unknown as StaffMember[])
      : [];
  const checkedIn = (
    (await db()
      .prepare(
        "SELECT COUNT(*) AS count FROM tickets WHERE checked_in_at IS NOT NULL AND voided=0",
      )
      .get()) as unknown as { count: number }
  ).count;
  return {
    me,
    events: list,
    orders,
    promos,
    staff,
    subscribers: await mailingList(),
    newsletters: await sentNewsletters(),
    stats: { ...totals, reviews: totals.reviews || 0, checkedIn },
    setup,
  };
}
export type DashboardData = Awaited<ReturnType<typeof dashboardData>>;
export async function saveEvent(input: unknown, actor = "owner") {
  const event = eventSchema.parse(input);
  await events();
  return await atomic(async () => {
    const id = event.id || randomUUID();
    const existing = event.id ? await eventById(id) : undefined;
    if (event.id && !existing) throw new Error("Event not found.");
    if (
      await db()
        .prepare("SELECT id FROM events WHERE slug=? AND id!=?")
        .get(event.slug, id)
    )
      throw new Error("That event URL is already in use.");
    if (event.status === "published" && !bookingOpen(event))
      throw new Error("Choose an event that has not ended before publishing.");
    if (
      existing &&
      event.capacity <
        existing.tickets.reduce((sum, t) => sum + t.sold + t.reserved, 0)
    )
      throw new Error(
        "Event capacity cannot be lower than sold and reserved tickets.",
      );
    const ids = event.tickets.flatMap((t) => (t.id ? [t.id] : []));
    if (new Set(ids).size !== ids.length)
      throw new Error("Ticket types must be unique.");
    for (const ticket of event.tickets) {
      if (ticket.id) {
        const previous = existing?.tickets.find((t) => t.id === ticket.id);
        if (!previous)
          throw new Error("Ticket type does not belong to this event.");
        if (ticket.capacity < previous.sold + previous.reserved)
          throw new Error(
            `${ticket.name}: capacity cannot be lower than sold and reserved tickets.`,
          );
      }
    }
    await db()
      .prepare(
        `INSERT INTO events (id,slug,name,description,venue,city,starts_at,ends_at,status,is_sample,capacity,category,fields,early_bird_until,early_bird_percent) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET
      slug=excluded.slug,name=excluded.name,description=excluded.description,venue=excluded.venue,city=excluded.city,
      starts_at=excluded.starts_at,ends_at=excluded.ends_at,status=excluded.status,is_sample=excluded.is_sample,capacity=excluded.capacity,category=excluded.category,fields=excluded.fields,
      early_bird_until=excluded.early_bird_until,early_bird_percent=excluded.early_bird_percent`,
      )
      .run(
        id,
        event.slug,
        event.name,
        event.description,
        event.venue,
        event.city,
        event.starts_at ? new Date(event.starts_at).toISOString() : "",
        event.ends_at ? new Date(event.ends_at).toISOString() : "",
        event.status,
        Number(event.is_sample),
        event.capacity,
        event.category,
        JSON.stringify(event.fields),
        event.early_bird_until
          ? new Date(event.early_bird_until).toISOString()
          : "",
        event.early_bird_until ? event.early_bird_percent : 0,
      );
    await db()
      .prepare("UPDATE ticket_types SET active=0 WHERE event_id=?")
      .run(id);
    for (const ticket of event.tickets) {
      const ticketId = ticket.id || randomUUID();
      await db()
        .prepare(
          `INSERT INTO ticket_types (id,event_id,name,description,price,capacity,active) VALUES (?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,description=excluded.description,price=excluded.price,capacity=excluded.capacity,active=excluded.active`,
        )
        .run(
          ticketId,
          id,
          ticket.name,
          ticket.description,
          ticket.price,
          ticket.capacity,
          Number(ticket.active),
        );
      if (ticket.valid_on)
        await db()
          .prepare(
            "INSERT INTO ticket_days (ticket_type_id,valid_on) VALUES (?,?) ON CONFLICT(ticket_type_id) DO UPDATE SET valid_on=excluded.valid_on",
          )
          .run(ticketId, ticket.valid_on);
      else
        await db().prepare("DELETE FROM ticket_days WHERE ticket_type_id=?").run(ticketId);
    }
    await audit(actor, "save_event", { event: id, status: event.status });
    return id;
  });
}
export async function savePromo(input: unknown, actor: string) {
  const promo = promoSchema.parse(input);
  const id = promo.id || randomUUID();
  if (!(await eventById(promo.eventId))) throw new Error("Event not found.");
  const clash = await db()
    .prepare("SELECT id FROM promo_codes WHERE event_id=? AND code=? AND id!=?")
    .get(promo.eventId, promo.code, id);
  if (clash) throw new Error("That code already exists for this event.");
  await db()
    .prepare(
      `INSERT INTO promo_codes (id,event_id,code,percent,max_uses,expires_at,active,created_at) VALUES (?,?,?,?,?,?,?,?)
       ON CONFLICT(id) DO UPDATE SET code=excluded.code,percent=excluded.percent,max_uses=excluded.max_uses,expires_at=excluded.expires_at,active=excluded.active`,
    )
    .run(
      id,
      promo.eventId,
      promo.code,
      promo.percent,
      promo.max_uses,
      promo.expires_at ? new Date(promo.expires_at).toISOString() : "",
      Number(promo.active),
      Date.now(),
    );
  await audit(actor, "save_promo", { code: promo.code, percent: promo.percent });
  return id;
}
export async function saveStaff(input: unknown, actor: string) {
  const staff = staffSchema.parse(input);
  if (
    staff.email === process.env.ADMIN_EMAIL?.toLowerCase() ||
    staff.email === (await ownerEmail())
  )
    throw new Error("That email is the festival owner account.");
  if (staff.password && staff.password.length < 12)
    throw new Error("Passwords need at least 12 characters.");
  return await atomic(async () => {
    const existing = staff.id
      ? await db().prepare("SELECT id FROM staff WHERE id=?").get(staff.id)
      : undefined;
    if (staff.id && !existing) throw new Error("Staff member not found.");
    if (!existing && !staff.password)
      throw new Error("Set a password for the new account.");
    const clash = await db()
      .prepare("SELECT id FROM staff WHERE email=? AND id!=?")
      .get(staff.email, staff.id || "");
    if (clash) throw new Error("Someone already uses that email.");
    const id = staff.id || randomUUID();
    if (!existing)
      await db()
        .prepare(
          "INSERT INTO staff (id,email,name,role,password_hash,active,created_at) VALUES (?,?,?,?,?,?,?)",
        )
        .run(id, staff.email, staff.name, staff.role, hashPassword(staff.password), Number(staff.active), Date.now());
    else {
      // Any change to someone's access signs them out everywhere.
      await db()
        .prepare(
          "UPDATE staff SET email=?,name=?,role=?,active=?,session_version=session_version+1 WHERE id=?",
        )
        .run(staff.email, staff.name, staff.role, Number(staff.active), id);
      if (staff.password)
        await db()
          .prepare("UPDATE staff SET password_hash=? WHERE id=?")
          .run(hashPassword(staff.password), id);
    }
    await audit(actor, "save_staff", { staff: id, role: staff.role, active: staff.active });
    return id;
  });
}
