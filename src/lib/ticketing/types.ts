export type FormField = {
  id: string;
  label: string;
  type: "text" | "select" | "checkbox";
  required: boolean;
  options: string[];
};
export type TicketType = {
  id: string;
  event_id: string;
  name: string;
  description: string;
  price: number;
  capacity: number;
  sold: number;
  reserved: number;
  available: number;
  active: number;
  /** Festival day this pass admits on (YYYY-MM-DD, Lagos time); empty = any day. */
  valid_on: string;
  /** Price a buyer pays right now, after any early-bird discount (kobo). */
  current_price: number;
};
export type Event = {
  id: string;
  slug: string;
  name: string;
  description: string;
  venue: string;
  city: string;
  starts_at: string;
  ends_at: string;
  status: "draft" | "published" | "archived";
  is_sample: number;
  capacity: number;
  category: string;
  fields: FormField[];
  tickets: TicketType[];
  /** Early-bird pricing runs until this moment (ISO); empty = none. */
  early_bird_until: string;
  early_bird_percent: number;
};
export type Order = {
  id: string;
  reference: string;
  event_id: string;
  ticket_type_id: string;
  name: string;
  email: string;
  quantity: number;
  amount: number;
  currency: string;
  status: "pending" | "paid" | "failed" | "review" | "reversed";
  answers: string;
  snapshot: string;
  created_at: number;
  expires_at: number;
  paid_at: number | null;
  email_status: string;
  email_error: string | null;
  /** "online" for Paystack sales, "comp" for complimentary tickets. */
  source: string;
  promo_code: string;
  discount: number;
  note: string;
};
export type Role = "admin" | "manager" | "door";
export type PromoCode = {
  id: string;
  event_id: string;
  code: string;
  percent: number;
  max_uses: number;
  expires_at: string;
  active: number;
  used: number;
};
export type StaffMember = {
  id: string;
  email: string;
  name: string;
  role: Role;
  active: number;
  created_at: number;
};
export type Ticket = {
  id: string;
  order_id: string;
  event_id: string;
  ordinal: number;
  checked_in_at: number | null;
  voided: number;
};
export const money = (amount: number) =>
  new Intl.NumberFormat("en-NG", {
    style: "currency",
    currency: "NGN",
    maximumFractionDigits: amount % 100 === 0 ? 0 : 2,
  }).format(amount / 100);
export const eventDate = (value: string, end?: string): string =>
  !value
    ? "November 2026 · exact date to be announced"
    : new Intl.DateTimeFormat("en-NG", {
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
        timeZone: "Africa/Lagos",
      }).format(new Date(value)) + (end ? ` – ${eventDate(end)}` : "");

export const bookingOpen = (event: Pick<Event, "starts_at" | "ends_at">) =>
  Number.isFinite(Date.parse(event.starts_at)) &&
  Date.parse(event.ends_at || event.starts_at) > Date.now();

/** Lagos calendar date (YYYY-MM-DD) for a moment in time. */
export const lagosDay = (at: number | Date = Date.now()) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Lagos",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(at));
export const dayLabel = (day: string) =>
  new Intl.DateTimeFormat("en-NG", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${day}T00:00:00Z`));
export const earlyBirdActive = (
  event: Pick<Event, "early_bird_until" | "early_bird_percent">,
  now = Date.now(),
) =>
  event.early_bird_percent > 0 &&
  Boolean(event.early_bird_until) &&
  Date.parse(event.early_bird_until) > now;
/** Price after early-bird discount, rounded to the whole naira. */
export const discounted = (price: number, percent: number) =>
  Math.round((price * (100 - percent)) / 100 / 100) * 100;

/** True for a ticket valid on every day of an event that spans several Lagos days. */
export function everyDayPass(snapshot: {
  validOn?: string;
  startsAt?: string;
  endsAt?: string;
}) {
  if (snapshot.validOn || !snapshot.startsAt || !snapshot.endsAt) return false;
  const start = Date.parse(snapshot.startsAt);
  const end = Date.parse(snapshot.endsAt);
  return (
    Number.isFinite(start) &&
    Number.isFinite(end) &&
    lagosDay(start) !== lagosDay(end)
  );
}

/** Public page for an event's tickets: the edition page for festival years. */
export const editionPages: Record<string, string> = {
  "cavic-2026": "/2026#tickets",
  "cavic-2027": "/2027#tickets",
};
export const eventPage = (event: { id: string; slug?: string }) =>
  editionPages[event.id] ?? (event.slug ? `/events/${event.slug}` : "/");
