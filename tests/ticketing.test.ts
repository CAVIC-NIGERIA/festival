import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHmac } from "node:crypto";
import {
  db,
  seed,
  orderById,
  orderTickets,
  ticketTypes,
  rateLimit,
} from "../src/lib/ticketing/db";
import {
  createOrder,
  fulfillPayment,
  checkIn,
  type Payment,
} from "../src/lib/ticketing/orders";
import {
  qrToken,
  validOrderToken,
  orderToken,
  validWebhook,
  validSession,
  makeSession,
} from "../src/lib/ticketing/security";
import { eventSchema } from "../src/lib/ticketing/validation";

const directory = mkdtempSync(join(tmpdir(), "cavic-tests-"));
process.env.DATABASE_PATH = join(directory, "test.sqlite");
process.env.TICKET_SECRET = "unit-test-ticket-secret-that-is-not-a-live-key";
process.env.AUTH_SECRET = "unit-test-session-secret-that-is-not-a-live-key";
process.env.ADMIN_EMAIL = "admin@example.com";
process.env.APP_URL = "http://localhost:3000";
beforeEach(async () => {
  await db().exec(
    "DELETE FROM tickets; DELETE FROM orders; DELETE FROM promo_codes; DELETE FROM ticket_days; DELETE FROM ticket_types; DELETE FROM events; DELETE FROM rate_limits; DELETE FROM staff; DELETE FROM audit_log; DELETE FROM subscribers; DELETE FROM newsletters; DELETE FROM settings;",
  );
  await seed();
  await db()
    .prepare("UPDATE events SET status='published',is_sample=0,starts_at=?,ends_at=?")
    .run(new Date(Date.now() + 86400000).toISOString(), new Date(Date.now() + 172800000).toISOString());
  await db()
    .prepare(
      "UPDATE ticket_types SET capacity=4,price=500000 WHERE id='cavic-general'",
    )
    .run();
});
after(async () => {
  db().close();
  rmSync(directory, { recursive: true, force: true });
});
const buyer = (quantity = 1) => ({
  eventId: "cavic-2026",
  ticketTypeId: "cavic-general",
  quantity,
  name: "Ada Buyer",
  email: "ada@example.com",
  consent: true as const,
  answers: { phone: "08000000000" },
});
const payment = (order: Awaited<ReturnType<typeof createOrder>>): Payment => ({
  reference: order.reference,
  status: "success",
  amount: order.amount,
  currency: "NGN",
  domain: "live",
  customer: { email: order.email },
});

test("server calculates amount; client-provided prices cannot override it", async () => {
  const order = await createOrder({ ...buyer(2), amount: 1 });
  assert.equal(order.amount, 1000000);
  assert.equal(order.status, "pending");
});
test("active inventory holds prevent overselling", async () => {
  await createOrder(buyer(3));
  await assert.rejects(
    async () => await createOrder(buyer(2)),
    /enough tickets/,
  );
  assert.equal((await ticketTypes("cavic-2026"))[0].available, 1);
});
test("expired unpaid holds release inventory", async () => {
  const order = await createOrder(buyer(4));
  await db().prepare("UPDATE orders SET expires_at=0 WHERE id=?").run(order.id);
  assert.equal((await ticketTypes("cavic-2026"))[0].available, 4);
  await assert.doesNotReject(async () => await createOrder(buyer(4)));
});
test("repeated payment confirmation fulfills an order once, with one ticket per quantity", async () => {
  const order = await createOrder(buyer(3));
  await fulfillPayment(payment(order));
  await fulfillPayment(payment(order));
  assert.equal((await orderById(order.id))?.status, "paid");
  assert.equal((await orderTickets(order.id)).length, 3);
  assert.equal((await ticketTypes("cavic-2026"))[0].sold, 3);
});
test("mismatched amounts, currencies, customer emails, and test-mode transactions issue no tickets", async () => {
  const order = await createOrder(buyer());
  for (const patch of [
    { amount: 1 },
    { currency: "USD" },
    { customer: { email: "other@example.com" } },
    { domain: "test" },
  ])
    await assert.rejects(
      async () => await fulfillPayment({ ...payment(order), ...patch }),
      /do not match/,
    );
  assert.equal((await orderTickets(order.id)).length, 0);
});
test("a pending payment never issues tickets", async () => {
  const order = await createOrder(buyer());
  await fulfillPayment({ ...payment(order), status: "pending" });
  assert.equal((await orderTickets(order.id)).length, 0);
});
test("late payment with exhausted inventory is flagged for review", async () => {
  const first = await createOrder(buyer(4));
  await db().prepare("UPDATE orders SET expires_at=0 WHERE id=?").run(first.id);
  const second = await createOrder(buyer(4));
  await fulfillPayment(payment(second));
  await fulfillPayment(payment(first));
  assert.equal((await orderById(first.id))?.status, "review");
  assert.equal((await orderTickets(first.id)).length, 0);
});
test("late successful payment can fulfill if inventory is still available", async () => {
  const order = await createOrder(buyer());
  await db().prepare("UPDATE orders SET expires_at=0 WHERE id=?").run(order.id);
  await fulfillPayment(payment(order));
  assert.equal((await orderTickets(order.id)).length, 1);
});
test("check-in rejects forged tickets, wrong events, and repeat admission", async () => {
  const order = await createOrder(buyer());
  await fulfillPayment(payment(order));
  const ticket = (await orderTickets(order.id))[0];
  const token = qrToken(ticket.id, ticket.event_id);
  await assert.rejects(
    async () => await checkIn(`${token}x`, ticket.event_id),
    /altered/,
  );
  await assert.rejects(
    async () => await checkIn(token, "another-event"),
    /different event/,
  );
  assert.equal((await checkIn(token, ticket.event_id)).name, "Ada Buyer");
  await assert.rejects(
    async () => await checkIn(token, ticket.event_id),
    /Already checked in/,
  );
});
test("reversed payments invalidate issued tickets and cannot be reissued by stale success events", async () => {
  const order = await createOrder(buyer());
  await fulfillPayment(payment(order));
  const ticket = (await orderTickets(order.id))[0];
  await fulfillPayment({ ...payment(order), status: "reversed" });
  await fulfillPayment(payment(order));
  assert.equal((await orderById(order.id))?.status, "reversed");
  await assert.rejects(
    async () =>
      await checkIn(qrToken(ticket.id, ticket.event_id), ticket.event_id),
    /not valid/,
  );
});
test("draft and sample events cannot accept orders", async () => {
  await db().exec("UPDATE events SET status='draft'");
  await assert.rejects(async () => await createOrder(buyer()), /not open/);
  await db().exec("UPDATE events SET status='published',is_sample=1");
  await assert.rejects(async () => await createOrder(buyer()), /not open/);
});
test("required form answers and dropdown options are checked on the server", async () => {
  await db()
    .prepare("UPDATE events SET fields=?")
    .run(
      JSON.stringify([
        {
          id: "diet",
          label: "Diet",
          type: "select",
          required: true,
          options: ["Regular", "Vegetarian"],
        },
      ]),
    );
  await assert.rejects(
    async () => await createOrder(buyer()),
    /Diet is required/,
  );
  await assert.rejects(
    async () => await createOrder({ ...buyer(), answers: { diet: "Invalid" } }),
    /Choose an option/,
  );
  await assert.doesNotReject(
    async () =>
      await createOrder({ ...buyer(), answers: { diet: "Vegetarian" } }),
  );
});
test("order access tokens are bound to an order, and sessions reject tampering", async () => {
  const token = orderToken("order-a");
  assert.equal(validOrderToken("order-a", token), true);
  assert.equal(validOrderToken("order-b", token), false);
  const session = makeSession();
  assert.equal(validSession(session), true);
  assert.equal(validSession(`${session}x`), false);
});
test("webhook signatures verify raw body and reject changes", async () => {
  process.env.PAYSTACK_SECRET_KEY = "sk_live_unit_test_fixture_only";
  const body = '{"event":"charge.success"}';
  const mac = createHmac("sha512", process.env.PAYSTACK_SECRET_KEY)
    .update(body)
    .digest("hex");
  assert.equal(validWebhook(body, mac), true);
  assert.equal(validWebhook(`${body} `, mac), false);
  assert.equal(validWebhook(body, null), false);
  delete process.env.PAYSTACK_SECRET_KEY;
});
test("rate limiting blocks repeated attempts", async () => {
  await rateLimit("login", 2, 60000);
  await rateLimit("login", 2, 60000);
  await assert.rejects(
    async () => await rateLimit("login", 2, 60000),
    /Too many attempts/,
  );
});
test("publishing sample content is rejected by the event schema", async () => {
  const result = eventSchema.safeParse({
    name: "Sample",
    slug: "sample",
    description: "A sample event description",
    venue: "Venue",
    city: "Lagos",
    starts_at: new Date().toISOString(),
    status: "published",
    is_sample: true,
    category: "Music",
    fields: [],
    tickets: [
      {
        name: "General",
        description: "",
        price: 10000,
        capacity: 10,
        active: true,
      },
    ],
  });
  assert.equal(result.success, false);
});

test("Cavic defaults to a real draft and a total capacity of 200", async () => {
  await db().exec(
    "DELETE FROM tickets; DELETE FROM orders; DELETE FROM promo_codes; DELETE FROM ticket_days; DELETE FROM ticket_types; DELETE FROM events;",
  );
  await seed();
  const { eventById } = await import("../src/lib/ticketing/db");
  const event = (await eventById("cavic-2026"))!;
  assert.equal(event.status, "draft");
  assert.equal(event.is_sample, 0);
  assert.equal(event.capacity, 200);
  assert.equal(event.city, "Abuja, Nigeria");
  assert.equal(event.starts_at, "2026-11-05T09:00:00.000Z");
  assert.equal(event.ends_at, "2026-11-07T18:30:00.000Z");
  assert.equal(event.venue, "No. 30 Agadez Crescent, Wuse 2");
  assert.equal(event.tickets[0].name, "Regular");
  assert.equal(event.tickets[0].price, 500000);
  await assert.rejects(() => createOrder(buyer()), /not open/);
});
test("different ticket types share the total event capacity", async () => {
  await db().prepare("UPDATE events SET capacity=3").run();
  await db()
    .prepare("INSERT INTO ticket_types (id,event_id,name,description,price,capacity,active) VALUES (?,?,?,?,?,?,?)")
    .run("another-tier", "cavic-2026", "Another tier", "", 900000, 10, 1);
  await createOrder(buyer(2));
  await assert.rejects(
    () => createOrder({ ...buyer(2), ticketTypeId: "another-tier" }),
    /enough tickets/,
  );
  assert.equal(
    (await ticketTypes("cavic-2026")).find((t) => t.id === "another-tier")
      ?.available,
    1,
  );
});
test("drafts save incomplete details but publishing needs a venue, date and price", async () => {
  const { saveEvent } = await import("../src/lib/ticketing/admin");
  const { eventById } = await import("../src/lib/ticketing/db");
  const event = (await eventById("cavic-2026"))!;
  const draft = {
    ...event,
    status: "draft",
    is_sample: false,
    venue: "",
    starts_at: "",
    ends_at: "",
    tickets: event.tickets.map((t) => ({ ...t, price: 0, active: true })),
  };
  await saveEvent(draft);
  await assert.rejects(
    () => saveEvent({ ...draft, status: "published" }),
    /venue|date|prices/i,
  );
});
test("concurrent purchases cannot oversell", async () => {
  const results = await Promise.allSettled([
    createOrder(buyer(3)),
    createOrder(buyer(3)),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  const rejected = results.find(
    (r) => r.status === "rejected",
  ) as PromiseRejectedResult;
  assert.match(rejected.reason.message, /enough tickets/);
  assert.equal((await ticketTypes("cavic-2026"))[0].available, 1);
  await assert.doesNotReject(() => createOrder(buyer(1)));
});

test("multi-day events keep sales open until their end and preserve the range on tickets", async () => {
  const start = new Date(Date.now() - 86400000).toISOString();
  const end = new Date(Date.now() + 86400000).toISOString();
  await db().prepare("UPDATE events SET starts_at=?,ends_at=?").run(start, end);
  const order = await createOrder(buyer());
  assert.equal(JSON.parse(order.snapshot).startsAt, start);
  assert.equal(JSON.parse(order.snapshot).endsAt, end);
  await db()
    .prepare("UPDATE events SET ends_at=?")
    .run(new Date(Date.now() - 1000).toISOString());
  await assert.rejects(() => createOrder(buyer()), /not open/);
});

test("event end must follow its start and single-day events close at the start", async () => {
  const { saveEvent } = await import("../src/lib/ticketing/admin");
  const { eventById } = await import("../src/lib/ticketing/db");
  const event = (await eventById("cavic-2026"))!;
  await assert.rejects(
    () =>
      saveEvent({
        ...event,
        is_sample: false,
        ends_at: new Date(Date.parse(event.starts_at) - 1000).toISOString(),
        tickets: event.tickets.map((t) => ({ ...t, active: true })),
      }),
    /end date/,
  );
  await db()
    .prepare("UPDATE events SET starts_at=?,ends_at='' ")
    .run(new Date(Date.now() - 1000).toISOString());
  await assert.rejects(() => createOrder(buyer()), /not open/);
});

// ---- 2027 additions: early bird, promo codes, day passes, comps, refunds, staff ----
import {
  createComp,
  quote,
} from "../src/lib/ticketing/orders";
import { lagosDay } from "../src/lib/ticketing/types";

const owner = { id: "owner", email: "admin@example.com", name: "Owner", role: "admin" as const };
async function setEarlyBird(percent: number, until: number) {
  await db()
    .prepare("UPDATE events SET early_bird_percent=?, early_bird_until=? WHERE id='cavic-2026'")
    .run(percent, new Date(until).toISOString());
}
async function addPromo(code: string, percent: number, extra: { max?: number; expires?: number; active?: number } = {}) {
  await db()
    .prepare(
      "INSERT INTO promo_codes (id,event_id,code,percent,max_uses,expires_at,active,created_at) VALUES (?,?,?,?,?,?,?,?)",
    )
    .run(code, "cavic-2026", code, percent, extra.max ?? 0,
      extra.expires ? new Date(extra.expires).toISOString() : "", extra.active ?? 1, Date.now());
}

test("early-bird discount applies until its end date, then the full price returns", async () => {
  await setEarlyBird(20, Date.now() + 86400000);
  const order = await createOrder(buyer(2));
  assert.equal(order.amount, 800000); // ₦4,000 x 2 instead of ₦5,000 x 2
  assert.equal(JSON.parse(order.snapshot).listPrice, 500000);
  await setEarlyBird(20, Date.now() - 1000);
  assert.equal((await createOrder({ ...buyer(1), email: "b@example.com" })).amount, 500000);
});
test("promo codes discount on top of early bird, and bad codes are refused", async () => {
  await setEarlyBird(20, Date.now() + 86400000);
  await addPromo("PRESS10", 10);
  const priced = await quote({ eventId: "cavic-2026", ticketTypeId: "cavic-general", quantity: 2, promoCode: "press10" });
  assert.deepEqual([priced.subtotal, priced.discount, priced.total], [800000, 80000, 720000]);
  const order = await createOrder({ ...buyer(2), promoCode: "press10" });
  assert.equal(order.amount, 720000);
  assert.equal(order.promo_code, "PRESS10");
  await assert.rejects(() => createOrder({ ...buyer(1), promoCode: "NOPE" }), /isn’t valid/);
  await addPromo("OLD", 10, { expires: Date.now() - 1000 });
  await assert.rejects(() => createOrder({ ...buyer(1), promoCode: "OLD" }), /expired/);
});
test("promo codes stop after their maximum number of uses", async () => {
  await addPromo("ONCE", 50, { max: 1 });
  await createOrder({ ...buyer(1), promoCode: "ONCE" });
  await assert.rejects(
    () => createOrder({ ...buyer(1), email: "c@example.com", promoCode: "ONCE" }),
    /fully used/,
  );
});
test("day passes only admit on their own festival day", async () => {
  const insert = db().prepare(
    "INSERT INTO ticket_types (id,event_id,name,description,price,capacity,active) VALUES (?,?,?,?,?,?,?)",
  );
  const day = db().prepare("INSERT INTO ticket_days (ticket_type_id,valid_on) VALUES (?,?)");
  await insert.run("day-today", "cavic-2026", "Day pass (today)", "", 500000, 10, 1);
  await day.run("day-today", lagosDay());
  await insert.run("day-later", "cavic-2026", "Day pass (later)", "", 500000, 10, 1);
  await day.run("day-later", "2099-01-01");
  for (const [type, email] of [["day-today", "t@example.com"], ["day-later", "l@example.com"]]) {
    const order = await createOrder({ ...buyer(1), ticketTypeId: type, email });
    await fulfillPayment(payment(order));
  }
  const ticketFor = async (email: string) => {
    const order = (await db().prepare("SELECT id FROM orders WHERE email=?").get(email)) as unknown as { id: string };
    const [ticket] = await orderTickets(order.id);
    return qrToken(ticket.id, "cavic-2026");
  };
  assert.equal((await checkIn(await ticketFor("t@example.com"), "cavic-2026")).ticketName, "Day pass (today)");
  const laterToken = await ticketFor("l@example.com");
  await assert.rejects(() => checkIn(laterToken, "cavic-2026"), /not today/);
});
test("complimentary tickets admit at the door, use capacity, and stay out of revenue", async () => {
  const id = await createComp(
    { eventId: "cavic-2026", ticketTypeId: "cavic-general", quantity: 2, name: "Guest Press", email: "press@example.com", note: "Daily Trust" },
    "admin@example.com",
  );
  const order = (await orderById(id))!;
  assert.equal(order.status, "paid");
  assert.equal(order.source, "comp");
  const tickets = await orderTickets(id);
  assert.equal(tickets.length, 2);
  assert.equal((await checkIn(qrToken(tickets[0].id, "cavic-2026"), "cavic-2026")).name, "Guest Press");
  assert.equal((await ticketTypes("cavic-2026"))[0].available, 2); // capacity 4 - 2 comps
  const { dashboardData } = await import("../src/lib/ticketing/admin");
  const data = await dashboardData(owner);
  assert.equal(data.stats.revenue, 0);
  assert.equal(data.stats.comps, 2);
});
test("door staff see no orders or revenue in the dashboard", async () => {
  const { dashboardData } = await import("../src/lib/ticketing/admin");
  await createComp(
    { eventId: "cavic-2026", ticketTypeId: "cavic-general", quantity: 1, name: "Guest", email: "g@example.com", note: "" },
    "admin@example.com",
  );
  const data = await dashboardData({ ...owner, role: "door" });
  assert.equal(data.orders.length, 0);
  assert.equal(data.stats.comps, 0);
  assert.ok(data.events.length > 0);
});
test("staff accounts store salted password hashes and changes sign people out", async () => {
  const { saveStaff } = await import("../src/lib/ticketing/admin");
  const { staffPasswordMatches, readSession, makeSession } = await import("../src/lib/ticketing/security");
  const id = await saveStaff(
    { email: "Door@Example.com", name: "Door Volunteer", role: "door", active: true, password: "a-long-door-password" },
    "admin@example.com",
  );
  const row = (await db().prepare("SELECT * FROM staff WHERE id=?").get(id)) as unknown as {
    email: string; password_hash: string; session_version: number;
  };
  assert.equal(row.email, "door@example.com");
  assert.ok(!row.password_hash.includes("a-long-door-password"));
  assert.equal(staffPasswordMatches("a-long-door-password", row.password_hash), true);
  assert.equal(staffPasswordMatches("wrong-password-123", row.password_hash), false);
  const session = readSession(makeSession({ id, session_version: row.session_version }));
  assert.equal(session?.kind, "staff");
  await saveStaff({ id, email: "door@example.com", name: "Door Volunteer", role: "door", active: false, password: "" }, "admin@example.com");
  const after = (await db().prepare("SELECT session_version,active FROM staff WHERE id=?").get(id)) as unknown as { session_version: number; active: number };
  assert.equal(after.active, 0);
  assert.ok(after.session_version > row.session_version);
  await assert.rejects(
    () => saveStaff({ email: "x@example.com", name: "Short", role: "manager", active: true, password: "short" }, "a"),
    /12 characters/,
  );
  await assert.rejects(
    () => saveStaff({ email: "admin@example.com", name: "Clash", role: "manager", active: true, password: "a-long-password-1" }, "a"),
    /owner/,
  );
});
test("refunds go through Paystack and cancel the tickets", async () => {
  const { refundOrder } = await import("../src/lib/ticketing/paystack");
  const order = await createOrder(buyer(1));
  await fulfillPayment(payment(order));
  const [ticket] = await orderTickets(order.id);
  const realFetch = globalThis.fetch;
  const previousKey = process.env.PAYSTACK_SECRET_KEY;
  process.env.PAYSTACK_SECRET_KEY = "sk_live_unit_test_only";
  let called = "";
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    called = `${url} ${init.body}`;
    return new Response(JSON.stringify({ status: true, data: { status: "pending" } }));
  }) as typeof fetch;
  try {
    await refundOrder(order.id, "admin@example.com");
  } finally {
    globalThis.fetch = realFetch;
    process.env.PAYSTACK_SECRET_KEY = previousKey;
  }
  assert.match(called, /api\.paystack\.co\/refund/);
  assert.match(called, new RegExp(order.reference));
  assert.equal((await orderById(order.id))!.status, "reversed");
  await assert.rejects(() => checkIn(qrToken(ticket.id, "cavic-2026"), "cavic-2026"), /not valid/);
});
test("Cavic 2027 starts as a private draft with day, student and VIP passes", async () => {
  const { eventById } = await import("../src/lib/ticketing/db");
  await db().prepare("UPDATE events SET status='draft' WHERE id='cavic-2027'").run();
  const event = (await eventById("cavic-2027"))!;
  assert.equal(event.status, "draft");
  assert.equal(event.early_bird_percent, 20);
  assert.equal(event.early_bird_until, "2027-08-31T22:59:59.000Z");
  assert.equal(event.tickets.length, 7);
  const vip = event.tickets.find((t) => t.id === "cavic-2027-vip")!;
  assert.equal(vip.price, 3000000);
  assert.equal(vip.valid_on, "");
  assert.deepEqual(
    event.tickets.filter((t) => t.valid_on).map((t) => t.valid_on).sort(),
    ["2027-11-04", "2027-11-04", "2027-11-05", "2027-11-05", "2027-11-06", "2027-11-06"],
  );
});

test("the database stays compatible with the live site's earlier code", async () => {
  // The previous release inserts ticket types positionally with seven values.
  await db()
    .prepare("INSERT INTO ticket_types VALUES (?,?,?,?,?,?,?)")
    .run("legacy-tier", "cavic-2026", "Legacy", "", 500000, 5, 1);
  assert.ok((await ticketTypes("cavic-2026")).some((t) => t.id === "legacy-tier" && t.valid_on === ""));
});

// ---- Passes valid on every day of a multi-day festival (e.g. 2027 VIP) ----
test("an every-day pass admits once per festival day, not just once", async () => {
  const order = await createOrder(buyer());
  await fulfillPayment(payment(order));
  const [ticket] = await orderTickets(order.id);
  const token = qrToken(ticket.id, ticket.event_id);
  await checkIn(token, ticket.event_id);
  await assert.rejects(() => checkIn(token, ticket.event_id), /Already checked in today/);
  // The next festival day: yesterday's scan does not block today's entry.
  await db()
    .prepare("UPDATE tickets SET checked_in_at=? WHERE id=?")
    .run(Date.now() - 86400000, ticket.id);
  assert.equal((await checkIn(token, ticket.event_id)).name, "Ada Buyer");
  await assert.rejects(() => checkIn(token, ticket.event_id), /Already checked in today/);
});
test("a ticket for a one-day event still admits only once", async () => {
  const start = Date.now() + 86400000;
  await db()
    .prepare("UPDATE events SET starts_at=?, ends_at=? WHERE id='cavic-2026'")
    .run(new Date(start).toISOString(), new Date(start + 3600000).toISOString());
  const order = await createOrder(buyer());
  await fulfillPayment(payment(order));
  const [ticket] = await orderTickets(order.id);
  const token = qrToken(ticket.id, ticket.event_id);
  await db()
    .prepare("UPDATE tickets SET checked_in_at=? WHERE id=?")
    .run(Date.now() - 86400000, ticket.id);
  await assert.rejects(() => checkIn(token, ticket.event_id), /Already checked in at/);
});
test("the 2027 VIP pass is valid on all three festival days", async () => {
  const { everyDayPass } = await import("../src/lib/ticketing/types");
  assert.equal(
    everyDayPass({ startsAt: "2027-11-04T09:00:00.000Z", endsAt: "2027-11-06T18:30:00.000Z" }),
    true,
  );
  assert.equal(
    everyDayPass({ validOn: "2027-11-04", startsAt: "2027-11-04T09:00:00.000Z", endsAt: "2027-11-06T18:30:00.000Z" }),
    false,
  );
});

// ---- Mailing list ----
test("mailing-list sign-ups are stored once, validated, and can be removed", async () => {
  const { subscribe, subscribers, removeSubscriber } = await import("../src/lib/ticketing/subscribers");
  await subscribe({ email: " Ada@Example.com ", source: "home" });
  await subscribe({ email: "ada@example.com", source: "festival-2027" });
  const list = await subscribers();
  assert.equal(list.length, 1);
  assert.equal(list[0].email, "ada@example.com");
  assert.equal(list[0].source, "home"); // first sign-up is kept
  await assert.rejects(() => subscribe({ email: "not-an-email", source: "home" }), /valid email/);
  await assert.rejects(() => subscribe({ email: "x@example.com", source: "<script>" }));
  await removeSubscriber("ADA@example.com", "admin@example.com");
  assert.equal((await subscribers()).length, 0);
});

// ---- Newsletters (Resend Broadcasts), with a fake Resend client ----
function fakeResend() {
  const contacts = new Map<string, { id: string; email: string; unsubscribed: boolean }>();
  const calls: { broadcasts: Record<string, unknown>[]; emails: Record<string, unknown>[]; segments: number } = { broadcasts: [], emails: [], segments: 0 };
  const ok = <T,>(data: T) => ({ data, error: null, headers: null }) as never;
  const fail = (message: string) => ({ data: null, error: { message, name: "validation_error", statusCode: 409 }, headers: null }) as never;
  const mail = {
    segments: {
      list: async () => ok({ object: "list", data: [], has_more: false }),
      create: async () => { calls.segments++; return ok({ object: "segment", id: "seg-1", name: "x" }); },
    },
    contacts: {
      create: async ({ email }: { email: string }) => {
        if (contacts.has(email)) return fail("Contact already exists");
        contacts.set(email, { id: `c-${contacts.size + 1}`, email, unsubscribed: false });
        return ok({ object: "contact", id: "x" });
      },
      update: async ({ email, unsubscribed }: { email: string; unsubscribed: boolean }) => {
        contacts.get(email)!.unsubscribed = unsubscribed;
        return ok({ object: "contact", id: "x" });
      },
      remove: async ({ email }: { email: string }) => { contacts.delete(email); return ok({}); },
      list: async () => ok({ object: "list", data: [...contacts.values()], has_more: false }),
      segments: { add: async () => ok({ id: "x" }) },
    },
    broadcasts: { create: async (b: Record<string, unknown>) => { calls.broadcasts.push(b); return ok({ id: "b-1" }); } },
    emails: { send: async (e: Record<string, unknown>) => { calls.emails.push(e); return ok({ id: "e-1" }); } },
  };
  return { mail: mail as never, contacts, calls };
}
test("sign-ups are copied to Resend, unsubscribes come back, and a newsletter goes to the segment", async () => {
  const { subscribe, subscribers } = await import("../src/lib/ticketing/subscribers");
  const nl = await import("../src/lib/ticketing/newsletter");
  const fake = fakeResend();
  nl.useMailClient(fake.mail);
  try {
    await subscribe({ email: "one@example.com", source: "home" });
    await nl.trySyncContact("one@example.com"); // as the sign-up form does
    await subscribe({ email: "two@example.com", source: "home" }); // signed up before Resend was connected
    assert.equal(fake.contacts.size, 1);
    fake.contacts.get("one@example.com")!.unsubscribed = true; // clicked unsubscribe in a newsletter
    const draft = { subject: "Open call <live>", body: "Hello,\n\nApply at https://www.cavicfestival.africa/festival-2027.html now." };
    const result = await nl.sendNewsletter(draft, "admin@example.com", fake.mail);
    assert.deepEqual(result, { recipients: 1, unsubscribed: 1 });
    assert.deepEqual((await subscribers()).map((s) => s.email), ["two@example.com"]);
    assert.equal(fake.contacts.size, 2);
    const sent = fake.calls.broadcasts[0];
    assert.equal(sent.segmentId, "seg-1");
    assert.equal(sent.send, true);
    assert.match(String(sent.html), /\{\{\{RESEND_UNSUBSCRIBE_URL\}\}\}/);
    assert.match(String(sent.html), /Open call &lt;live&gt;/); // escaped
    assert.match(String(sent.html), /<a href="https:\/\/www\.cavicfestival\.africa\/festival-2027\.html"/);
    assert.equal(fake.calls.segments, 1); // segment created once and remembered
    assert.equal((await nl.newsletters())[0].recipients, 1);
    await nl.sendTest(draft, "admin@example.com", fake.mail);
    assert.deepEqual(fake.calls.emails[0].to, ["admin@example.com"]);
    await assert.rejects(() => nl.sendNewsletter({ subject: "Hi", body: "short" }, "admin@example.com", fake.mail), /subject/);
  } finally {
    nl.useMailClient(undefined);
  }
});

// ---- Contact import ----
test("contacts import from a pasted table: new, existing, opted-out and invalid rows", async () => {
  const { subscribe, subscribers, importSubscribers } = await import("../src/lib/ticketing/subscribers");
  await subscribe({ email: "web@example.com", source: "home" }); // already on the list from the website
  const table = [
    "email\tname\tphone\tsource\tsigned_up\tnewsletter",
    "web@example.com\tWeb Person\t+2348000000001\tArt showcase\t2022-10-28\tno",
    "New@Example.com\tNew Person\t+2348000000002\tCreative Hustle\t2023-02-02\tyes",
    "quiet@example.com\tQuiet Person\t\tCreative Hustle\t2023-02-02\tno",
    "not-an-email\tBad Row\t080\tCreative Hustle\t2023-02-02\tyes",
  ].join("\n");
  const result = await importSubscribers(table, "admin@example.com");
  assert.deepEqual([result.added, result.updated, result.skipped], [2, 1, 1]);
  const list = Object.fromEntries((await subscribers()).map((s) => [s.email, s]));
  assert.equal(list["web@example.com"].name, "Web Person"); // blank filled in
  assert.equal(list["web@example.com"].newsletter, 1); // website sign-up keeps newsletters on
  assert.equal(list["new@example.com"].phone, "+2348000000002");
  assert.equal(list["new@example.com"].created_at, Date.parse("2023-02-02"));
  assert.equal(list["quiet@example.com"].newsletter, 0);
  // CSV with quotes works too, and a re-import changes nothing.
  const again = await importSubscribers('email,name\n"new@example.com","Person, New"', "admin@example.com");
  assert.deepEqual([again.added, again.updated], [0, 1]);
  assert.equal((await subscribers()).find((s) => s.email === "new@example.com")!.name, "New Person");
  await assert.rejects(() => importSubscribers("name\nNo Email", "admin@example.com"), /email/);
});
test("owner recovery: one-time code sets a new password and signs old owner sessions out", async () => {
  const { recoverOwner, ownerPasswordOk, ownerSessionVersion, recoveryOpen } =
    await import("../src/lib/ticketing/owner-recovery");
  const { hashPassword, readSession } = await import("../src/lib/ticketing/security");
  process.env.ADMIN_PASSWORD = "the-old-owner-password";
  const recovery = { hash: hashPassword("ABCDE-FGHJK-LMNPQ"), expires: new Date(Date.now() + 3600000).toISOString() };
  assert.equal(recoveryOpen(null), false);
  assert.equal(recoveryOpen({ ...recovery, expires: new Date(Date.now() - 1000).toISOString() }), false);
  await assert.rejects(recoverOwner("ABCDE-FGHJK-LMNPQ", "short", "1.1.1.1", recovery), /12 characters/);
  await assert.rejects(recoverOwner("WRONG-CODE", "a-brand-new-password", "1.1.1.2", recovery), /not right/);
  await assert.rejects(
    recoverOwner("ABCDE-FGHJK-LMNPQ", "a-brand-new-password", "1.1.1.3", { ...recovery, expires: new Date(Date.now() - 1000).toISOString() }),
    /no valid recovery code/,
  );
  const oldSession = readSession(makeSession(undefined, await ownerSessionVersion()));
  assert.equal(oldSession?.kind, "owner");
  await db().prepare("INSERT INTO staff (id,email,name,role,password_hash,active,session_version,created_at) VALUES ('s1','door@example.com','Door','door','x',1,1,0)").run();
  await assert.rejects(
    recoverOwner("ABCDE-FGHJK-LMNPQ", "a-brand-new-password", "1.1.1.6", recovery, "door@example.com"),
    /team member already uses/,
  );
  await assert.rejects(recoverOwner("ABCDE-FGHJK-LMNPQ", "a-brand-new-password", "1.1.1.7", recovery, "not-an-email"), /valid email/);
  const result = await recoverOwner(" ABCDE-FGHJK-LMNPQ ", "a-brand-new-password", "1.1.1.4", recovery, " Owner@Example.org ");
  assert.equal(result.email, "owner@example.org");
  const { ownerEmail } = await import("../src/lib/ticketing/owner-recovery");
  assert.equal(await ownerEmail(), "owner@example.org");
  assert.equal(await ownerPasswordOk("a-brand-new-password"), true);
  assert.equal(await ownerPasswordOk("the-old-owner-password"), false);
  assert.notEqual(await ownerSessionVersion(), oldSession?.kind === "owner" ? oldSession.ov : -1);
  await assert.rejects(recoverOwner("ABCDE-FGHJK-LMNPQ", "another-new-password", "1.1.1.5", recovery), /already been used/);
  const row = await db().prepare("SELECT value FROM settings WHERE key='owner_password_hash'").get();
  assert.match(String(row?.value), /^scrypt\$/);
  assert.ok(!String(row?.value).includes("a-brand-new-password"));
  const logged = await db().prepare("SELECT count(*) AS n FROM audit_log WHERE action='owner_password_recovered'").get();
  assert.equal(Number(logged?.n), 1);
});
test("owner recovery stops after a few wrong guesses from one address", async () => {
  const { recoverOwner } = await import("../src/lib/ticketing/owner-recovery");
  const { hashPassword } = await import("../src/lib/ticketing/security");
  const recovery = { hash: hashPassword("ABCDE-FGHJK-LMNPQ"), expires: new Date(Date.now() + 3600000).toISOString() };
  for (let i = 0; i < 5; i++)
    await assert.rejects(recoverOwner(`GUESS-${i}`, "a-brand-new-password", "9.9.9.9", recovery), /not right/);
  await assert.rejects(recoverOwner("ABCDE-FGHJK-LMNPQ", "a-brand-new-password", "9.9.9.9", recovery), /Too many attempts/);
});
test("email setup from the dashboard: add, verify, and a sender saved only on a verified domain", async () => {
  const { emailSetup, verifyEmailDomain, saveEmailSender, addEmailDomain, useEmailFetch } = await import("../src/lib/ticketing/email-setup");
  const { emailReady, emailSender } = await import("../src/lib/ticketing/email");
  const saved = { key: process.env.RESEND_API_KEY, from: process.env.EMAIL_FROM };
  process.env.RESEND_API_KEY = "re_test_key";
  delete process.env.EMAIL_FROM;
  const domains: Record<string, { id: string; name: string; status: string }> = {
    d1: { id: "d1", name: "mail.cavicfestival.africa", status: "verified" },
  };
  const calls: string[] = [];
  useEmailFetch((async (url: string, init?: RequestInit) => {
    const method = init?.method || "GET";
    calls.push(`${method} ${url}`);
    const path = url.replace("https://api.resend.com", "");
    let body: unknown;
    if (path === "/domains" && method === "POST") {
      const { name } = JSON.parse(String(init?.body));
      domains.d2 = { id: "d2", name, status: "not_started" };
      body = domains.d2;
    } else if (path === "/domains") body = { data: Object.values(domains) };
    else if (path.endsWith("/verify")) body = { id: path.split("/")[2] };
    else {
      const d = domains[path.split("/")[2]];
      body = { ...d, records: [{ record: "DKIM", name: "resend._domainkey", type: "TXT", status: d.status, value: "p=KEY" }, { record: "SPF", name: "send", type: "MX", status: d.status, value: "feedback-smtp.eu-west-1.amazonses.com", priority: 10 }] };
    }
    return new Response(JSON.stringify(body), { status: 200 });
  }) as typeof fetch);
  try {
    assert.equal(await emailReady(), false);
    const first = await emailSetup();
    assert.deepEqual(first.domains.map((d) => [d.name, d.domain?.status ?? null]), [["cavicfestival.africa", null], ["mail.cavicfestival.africa", "verified"]]);
    await assert.rejects(addEmailDomain({ domain: "example.com" }, "admin@example.com"), /can't be used/);
    const added = await addEmailDomain({ domain: "cavicfestival.africa" }, "admin@example.com");
    assert.equal(added.domains[0].domain?.status, "not_started");
    assert.equal(added.domains[0].domain?.records[1].priority, 10);
    await assert.rejects(saveEmailSender({ name: "Cavic Festival", local: "tickets", domain: "cavicfestival.africa" }, "admin@example.com"), /hasn't verified/);
    await verifyEmailDomain({ domain: "cavicfestival.africa" }, "admin@example.com");
    assert.ok(calls.includes("POST https://api.resend.com/domains/d2/verify"));
    domains.d2.status = "verified";
    await assert.rejects(saveEmailSender({ name: "Cavic Festival", local: "bad address", domain: "cavicfestival.africa" }, "admin@example.com"), /letters, numbers/);
    const done = await saveEmailSender({ name: 'Cavic "Festival" <x>', local: "Tickets", domain: "cavicfestival.africa" }, "admin@example.com");
    assert.equal(done.sender, "Cavic Festival x <tickets@cavicfestival.africa>");
    assert.equal(await emailSender(), "Cavic Festival x <tickets@cavicfestival.africa>");
    assert.equal(await emailReady(), true);
    process.env.EMAIL_FROM = "Env Sender <env@mail.cavicfestival.africa>";
    assert.equal(await emailSender(), "Env Sender <env@mail.cavicfestival.africa>");
    await assert.rejects(saveEmailSender({ name: "A", local: "b" }, "admin@example.com"), /server environment/);
    useEmailFetch((async () => new Response(JSON.stringify({ name: "restricted_api_key", message: "This API key is restricted to only send emails" }), { status: 401 })) as typeof fetch);
    assert.match(String((await emailSetup()).problem), /may only send/);
  } finally {
    useEmailFetch(undefined);
    if (saved.key === undefined) delete process.env.RESEND_API_KEY; else process.env.RESEND_API_KEY = saved.key;
    if (saved.from === undefined) delete process.env.EMAIL_FROM; else process.env.EMAIL_FROM = saved.from;
  }
});
