"use client";
import { useState, useRef, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowDownToLine,
  ArrowLeft,
  ArrowUpRight,
  CalendarDays,
  Check,
  ChevronRight,
  CircleHelp,
  FileText,
  LayoutDashboard,
  LogOut,
  Mail,
  Plus,
  QrCode,
  Search,
  Settings2,
  Ticket,
  Percent,
  Trash2,
  UserCog,
  Users,
  X,
} from "lucide-react";
import type { DashboardData } from "@/lib/ticketing/admin";
import type { Event, FormField, Role } from "@/lib/ticketing/types";
import { dayLabel, eventDate, money } from "@/lib/ticketing/types";
import { Brand } from "./brand";

type View =
  | "overview"
  | "events"
  | "forms"
  | "orders"
  | "promos"
  | "mailing"
  | "checkin"
  | "team"
  | "settings";
// Who sees what: door staff scan tickets; managers run orders, guests and codes; admins do everything.
const navigation: {
  id: View;
  label: string;
  icon: typeof Ticket;
  roles: Role[];
}[] = [
  { id: "overview", label: "Overview", icon: LayoutDashboard, roles: ["admin", "manager"] },
  { id: "events", label: "Events & tickets", icon: CalendarDays, roles: ["admin"] },
  { id: "forms", label: "Registration forms", icon: FileText, roles: ["admin"] },
  { id: "orders", label: "Orders & attendees", icon: Users, roles: ["admin", "manager"] },
  { id: "promos", label: "Promo codes", icon: Percent, roles: ["admin", "manager"] },
  { id: "mailing", label: "Mailing list", icon: Mail, roles: ["admin", "manager"] },
  { id: "checkin", label: "Check-in", icon: QrCode, roles: ["admin", "manager", "door"] },
  { id: "team", label: "Team", icon: UserCog, roles: ["admin"] },
  { id: "settings", label: "Setup", icon: Settings2, roles: ["admin"] },
];
async function api(body?: object): Promise<any> {
  const response = await fetch(
    "/api/admin",
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : { cache: "no-store" },
  );
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Please try again.");
  return data;
}
export function Dashboard({ initial }: { initial: DashboardData }) {
  const [data, setData] = useState(initial);
  const role = data.me.role;
  const nav = navigation.filter((n) => n.roles.includes(role));
  const [view, setView] = useState<View>(role === "door" ? "checkin" : "overview");
  const initials = data.me.name
    .split(/\s+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  const [editor, setEditor] = useState<Event | "new" | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const router = useRouter();
  const refresh = async () => setData(await api());
  async function logout() {
    await fetch("/api/auth", { method: "DELETE" });
    router.push("/login");
    router.refresh();
  }
  function navigate(next: View) {
    setView(next);
    setEditor(null);
    setError("");
    setNotice("");
  }
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [pending, setPending] = useState("");
  async function orderAction(action: string, id: string, extra: object = {}) {
    if (
      action === "refund_order" &&
      !window.confirm(
        "Refund this order in full through Paystack? Its tickets stop working immediately.",
      )
    )
      return;
    let reason = "";
    if (action === "cancel_order") {
      const answer = window.prompt(
        "Cancel these tickets without a Paystack refund? Add a short reason (for example, refunded by bank transfer).",
      );
      if (answer === null) return;
      reason = answer;
    }
    setPending(id);
    setError("");
    try {
      await api({ action, id, reason, ...extra });
      await refresh();
      setNotice(
        {
          verify_order: "Payment status refreshed.",
          resend_email: "Delivery checked. See the email status for the result.",
          refund_order:
            "Refund sent to Paystack. The tickets are cancelled; the buyer usually receives the money within a few working days.",
          cancel_order: "Tickets cancelled.",
        }[action] || "Done.",
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Request failed.");
    } finally {
      setPending("");
    }
  }
  const orders = data.orders.filter(
    (o) =>
      `${o.name} ${o.email} ${o.reference}`
        .toLowerCase()
        .includes(search.toLowerCase()) &&
      (status === "all" ||
        (status === "complimentary" ? o.source === "comp" : o.status === status)),
  );
  return (
    <div className="cavic-ticketing dashboard-shell">
      <aside className="sidebar">
        <Brand light />
        <div className="workspace-tag">
          <span className="workspace-avatar">C</span>
          <span>
            Cavic workspace<small>Organiser dashboard</small>
          </span>
        </div>
        <span className="sidebar-label">WORKSPACE</span>
        <nav aria-label="Dashboard">
          {nav.map((item) => (
            <button
              key={item.id}
              className={view === item.id ? "active" : ""}
              onClick={() => navigate(item.id)}
            >
              <item.icon size={18} />
              {item.label}
              {view === item.id && <span className="nav-dot" />}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <Link href="/" target="_blank">
            <ArrowUpRight size={17} />
            View public site
          </Link>
          <button onClick={logout}>
            <LogOut size={17} />
            Sign out
          </button>
          <span className="sidebar-note">Made for moments that matter.</span>
        </div>
      </aside>
      <div className="dashboard-body">
        <header className="dashboard-topbar">
          <span>
            WORKSPACE <ChevronRight size={12} />{" "}
            {nav.find((n) => n.id === view)?.label}
          </span>
          <div>
            <span
              className={`mode-pill ${data.setup.payments ? "" : "unconfigured"}`}
            >
              {data.setup.preview ? "PREVIEW" : data.setup.payments ? "LIVE PAYMENTS" : "PAYMENTS NEED SETUP"}
            </span>
            <span className="admin-avatar" title={`${data.me.name} · ${role}`}>
              {initials || "CA"}
            </span>
          </div>
        </header>
        <div className="dashboard-main">
          {data.setup.preview && (
            <p className="notice">
              Preview only. Use sample details. Changes may reset at any time.
              Payments, refunds and ticket emails are disabled.
            </p>
          )}
          {notice && (
            <div role="status" className="notice success">
              {notice}
              <button
                aria-label="Dismiss notification"
                onClick={() => setNotice("")}
              >
                <X size={14} />
              </button>
            </div>
          )}
          {error && (
            <p role="alert" className="notice error">
              {error}
            </p>
          )}
          {editor ? (
            <EventEditor
              event={editor === "new" ? undefined : editor}
              initialTab={view === "forms" ? "fields" : "details"}
              onClose={() => setEditor(null)}
              onSaved={async () => {
                await refresh();
                setEditor(null);
                setNotice("Your changes are saved.");
              }}
            />
          ) : (
            <>
              <div className="page-title">
                <div>
                  <span className="eyebrow">
                    {view === "overview"
                      ? "LET’S MAKE IT HAPPEN"
                      : "YOUR WORKSPACE"}
                  </span>
                  <h1>
                    {
                      {
                        overview: "Festival overview.",
                        events: "Events & tickets.",
                        forms: "Registration forms.",
                        orders: "Orders & attendees.",
                        checkin: "Festival check-in.",
                        promos: "Promo codes.",
                        mailing: "Mailing list.",
                        team: "Your team.",
                        settings: "Payment & delivery setup.",
                      }[view]
                    }
                  </h1>
                  <p>
                    {
                      {
                        overview:
                          "Your events, your people, your progress. All right here.",
                        events:
                          "Plan the experience. Set the price. Open the doors.",
                        forms:
                          "Customise the information you collect at checkout.",
                        orders:
                          "Track purchases, registration answers, and ticket delivery.",
                        checkin:
                          "Scan a ticket. Check it once. Welcome guests to the festival.",
                        promos:
                          "Discount codes for partners, press and campaigns. Applied on top of early-bird prices.",
                        mailing:
                          "Everyone who signed up for festival news on the website.",
                        team:
                          "Give each person their own sign-in, with only the access they need.",
                        settings:
                          "Connect the essentials to accept payments and deliver tickets.",
                      }[view]
                    }
                  </p>
                </div>
                {role === "admin" && ["overview", "events"].includes(view) && (
                  <button
                    className="button"
                    onClick={() => {
                      setView("events");
                      setEditor("new");
                    }}
                  >
                    <Plus size={17} />
                    Create event
                  </button>
                )}
              </div>
              {view === "overview" && (
                <>
                  <div className="stats-grid">
                    <Stat
                      label="GROSS TICKET SALES"
                      value={money(data.stats.revenue)}
                      caption="Confirmed payments before fees"
                      icon={ArrowUpRight}
                    />
                    <Stat
                      label="TICKETS SOLD"
                      value={String(data.stats.tickets)}
                      caption={`Plus ${data.stats.comps} complimentary`}
                      icon={Ticket}
                    />
                    <Stat
                      label="LIVE EVENTS"
                      value={String(
                        data.events.filter((e) => e.status === "published")
                          .length,
                      )}
                      caption="Experiences ready to book"
                      icon={CalendarDays}
                    />
                    <Stat
                      label="CHECKED IN"
                      value={String(data.stats.checkedIn)}
                      caption="Guests welcomed at the door"
                      icon={QrCode}
                    />
                  </div>
                  {data.stats.reviews > 0 && (
                    <div className="notice error">
                      {data.stats.reviews} paid order(s) need your review
                      because their inventory hold expired. Open Orders &
                      attendees to arrange resolution.
                    </div>
                  )}
                  <div className="overview-grid">
                    <section className="panel">
                      <div className="panel-heading">
                        <h2>Your events</h2>
                        <button
                          className="text-button"
                          onClick={() => navigate("events")}
                        >
                          View all <ArrowUpRight size={14} />
                        </button>
                      </div>
                      {data.events.map((event) => (
                        <EventRow
                          key={event.id}
                          event={event}
                          onEdit={() => {
                            setView("events");
                            setEditor(event);
                          }}
                        />
                      ))}
                    </section>
                    <section className="getting-started">
                      <span className="eyebrow">FROM IDEA TO FULL HOUSE</span>
                      <h2>
                        Let’s get you
                        <br />
                        on the calendar.
                      </h2>
                      <p>Three small steps to your first great experience.</p>
                      <SetupStep
                        done={data.events.some(
                          (e) => !e.is_sample && e.status === "published",
                        )}
                        number="01"
                        label="Publish your event"
                        onClick={() => navigate("events")}
                      />
                      <SetupStep
                        done={data.setup.payments}
                        number="02"
                        label="Connect live payments"
                        onClick={() => navigate("settings")}
                      />
                      <SetupStep
                        done={data.setup.email}
                        number="03"
                        label="Set up ticket delivery"
                        onClick={() => navigate("settings")}
                      />
                      <span className="asterisk">✳</span>
                    </section>
                  </div>
                  <section className="panel">
                    <div className="panel-heading">
                      <h2>Recent orders</h2>
                      <button
                        className="text-button"
                        onClick={() => navigate("orders")}
                      >
                        All orders <ArrowUpRight size={14} />
                      </button>
                    </div>
                    {!data.orders.length ? (
                      <Empty
                        icon={Ticket}
                        title="Your first ticket is waiting to happen."
                        text="Once your event is published and payments are connected, purchases will appear here."
                      />
                    ) : (
                      <div className="mini-orders">
                        {data.orders.slice(0, 5).map((o) => (
                          <div key={o.id}>
                            <span>
                              <strong>{o.name}</strong>
                              <small>{o.email}</small>
                            </span>
                            <Status value={o.status} />
                            <strong>{money(o.amount)}</strong>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                </>
              )}
              {view === "events" && (
                <section className="panel">
                  <div className="panel-heading">
                    <h2>
                      All events{" "}
                      <span className="count-badge">{data.events.length}</span>
                    </h2>
                    <span className="muted">
                      Drafts are private until published.
                    </span>
                  </div>
                  {data.events.map((event) => (
                    <EventRow
                      key={event.id}
                      event={event}
                      onEdit={() => setEditor(event)}
                    />
                  ))}
                </section>
              )}
              {view === "forms" && (
                <>
                  <div className="notice">
                    Name and email are always collected. Add text fields,
                    dropdowns, or consent checkboxes per event. Answers are
                    saved with each order.
                  </div>
                  <div className="form-cards">
                    {data.events.map((event) => (
                      <section className="panel form-card" key={event.id}>
                        <div className="panel-heading">
                          <FileText size={23} />
                          <Status value={event.status} />
                        </div>
                        <h2>{event.name}</h2>
                        <p className="muted">
                          Buyer registration form · {event.fields.length + 2}{" "}
                          fields
                        </p>
                        <div className="form-field-preview">
                          <span>
                            Full name <b>Required</b>
                          </span>
                          <span>
                            Email address <b>Required</b>
                          </span>
                          {event.fields.map((f) => (
                            <span key={f.id}>
                              {f.label}
                              <b>{f.required ? "Required" : "Optional"}</b>
                            </span>
                          ))}
                        </div>
                        <button
                          className="button secondary wide"
                          onClick={() => setEditor(event)}
                        >
                          Manage form <ArrowUpRight size={16} />
                        </button>
                      </section>
                    ))}
                  </div>
                </>
              )}
              {view === "orders" && (
                <CompForm
                  events={data.events}
                  onDone={async (message) => {
                    await refresh();
                    setNotice(message);
                  }}
                />
              )}
              {view === "orders" && (
                <section className="panel">
                  <div className="orders-toolbar">
                    <label className="search-field">
                      <Search size={17} />
                      <input
                        aria-label="Search orders"
                        placeholder="Search name, email, or reference…"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                      />
                    </label>
                    <select
                      aria-label="Filter orders by status"
                      value={status}
                      onChange={(e) => setStatus(e.target.value)}
                    >
                      <option value="all">All statuses</option>
                      {["paid", "pending", "failed", "review", "reversed", "complimentary"].map(
                        (s) => (
                          <option key={s}>{s}</option>
                        ),
                      )}
                    </select>
                    <a
                      className="button secondary small"
                      href="/api/admin/export"
                    >
                      <ArrowDownToLine size={16} />
                      Export CSV
                    </a>
                  </div>
                  {!orders.length ? (
                    <Empty
                      icon={Users}
                      title={
                        data.orders.length
                          ? "No orders match your search."
                          : "Meet your future guests."
                      }
                      text={
                        data.orders.length
                          ? "Try a different name or status."
                          : "Purchases and registration answers will appear here after checkout."
                      }
                    />
                  ) : (
                    <div className="table-wrap">
                      <table>
                        <thead>
                          <tr>
                            <th>Buyer / event</th>
                            <th>Tickets</th>
                            <th>Amount</th>
                            <th>Status</th>
                            <th>Delivery</th>
                            <th>Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {orders.map((o) => {
                            const snapshot = JSON.parse(o.snapshot);
                            return (
                              <tr key={o.id}>
                                <td>
                                  <strong>{o.name}</strong>
                                  <small>{o.email}</small>
                                  <small>{snapshot.eventName}</small>
                                  <details>
                                    <summary>Registration answers</summary>
                                    {JSON.parse(o.answers).map(
                                      (
                                        a: { label: string; value: unknown },
                                        i: number,
                                      ) => (
                                        <p key={i}>
                                          <b>{a.label}:</b> {String(a.value)}
                                        </p>
                                      ),
                                    )}
                                    <small>{o.reference}</small>
                                  </details>
                                </td>
                                <td>
                                  {o.quantity}
                                  <small>{snapshot.ticketName}</small>
                                  {snapshot.validOn && (
                                    <small>{dayLabel(snapshot.validOn)}</small>
                                  )}
                                </td>
                                <td>
                                  {o.source === "comp" ? (
                                    <>
                                      Complimentary
                                      {o.note && <small>{o.note}</small>}
                                    </>
                                  ) : (
                                    <>
                                      {money(o.amount)}
                                      {o.promo_code && (
                                        <small>
                                          {o.promo_code} −{money(o.discount)}
                                        </small>
                                      )}
                                    </>
                                  )}
                                </td>
                                <td>
                                  <Status value={o.status} />
                                  {o.status === "pending" &&
                                    o.expires_at <= Date.now() && (
                                      <small>Hold expired</small>
                                    )}
                                </td>
                                <td>
                                  <span
                                    className={`delivery-status ${o.email_status === "sent" ? "good" : ""}`}
                                  >
                                    {o.email_status}
                                  </span>
                                  {o.email_error && (
                                    <small>{o.email_error}</small>
                                  )}
                                </td>
                                <td>
                                  <div className="order-actions">
                                    <a href={o.url} target="_blank">
                                      View order ↗
                                    </a>
                                    {o.source !== "comp" && (
                                      <button
                                        disabled={
                                          pending === o.id || !data.setup.payments
                                        }
                                        onClick={() =>
                                          orderAction("verify_order", o.id)
                                        }
                                      >
                                        Verify payment
                                      </button>
                                    )}
                                    {role === "admin" &&
                                      ["paid", "review"].includes(o.status) &&
                                      o.source !== "comp" && (
                                        <button
                                          disabled={pending === o.id || !data.setup.payments}
                                          onClick={() => orderAction("refund_order", o.id)}
                                        >
                                          Refund
                                        </button>
                                      )}
                                    {role === "admin" &&
                                      ["paid", "review"].includes(o.status) && (
                                        <button
                                          disabled={pending === o.id}
                                          onClick={() => orderAction("cancel_order", o.id)}
                                        >
                                          Cancel tickets
                                        </button>
                                      )}
                                    {o.note && o.source !== "comp" && <small>{o.note}</small>}
                                    {o.status === "paid" && (
                                      <button
                                        disabled={
                                          pending === o.id ||
                                          o.email_status === "sent" ||
                                          !data.setup.email
                                        }
                                        onClick={() =>
                                          orderAction("resend_email", o.id)
                                        }
                                      >
                                        Retry email
                                      </button>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                  <div className="table-footer">
                    Showing {orders.length} of the latest {data.orders.length}{" "}
                    orders. CSV includes all orders.
                  </div>
                </section>
              )}
              {view === "promos" && (
                <PromoCodes
                  events={data.events}
                  promos={data.promos}
                  onSaved={async (message) => {
                    await refresh();
                    setNotice(message);
                  }}
                />
              )}
              {view === "mailing" && (
                <MailingList
                  subscribers={data.subscribers}
                  newsletters={data.newsletters}
                  canSend={role === "admin"}
                  emailReady={data.setup.email}
                  onSaved={async (message) => {
                    await refresh();
                    setNotice(message);
                  }}
                />
              )}
              {view === "team" && (
                <Team
                  staff={data.staff}
                  onSaved={async (message) => {
                    await refresh();
                    setNotice(message);
                  }}
                />
              )}
              {view === "checkin" && (
                <CheckIn events={data.events} onSuccess={refresh} />
              )}
              {view === "settings" && (
                <div className="settings-grid">
                  <section className="panel">
                    <div className="panel-heading">
                      <h2>Connections</h2>
                      <Settings2 size={19} />
                    </div>
                    <Connection
                      ready={data.setup.payments}
                      name="Paystack"
                      text="Live payments, securely collected in a popup."
                    />
                    <Connection
                      ready={data.setup.email}
                      name="Ticket email"
                      text="QR tickets and booking links delivered through Resend."
                    />
                    <div className="connection">
                      <span>
                        <strong>Data storage</strong>
                        <small>{data.setup.database}</small>
                      </span>
                      <span className="status published">Connected</span>
                    </div>
                  </section>
                  <EmailSetupPanel onSaved={refresh} />
                  <section className="panel setup-guide">
                    <CircleHelp size={24} />
                    <h2>Before opening sales</h2>
                    <p>
                      Confirm the event date and venue, add ticket prices, then
                      publish. Cavic 2026 starts with a capacity of 200. Your
                      developer can configure Paystack, email delivery, and
                      scheduled payment checks in your server environment.
                    </p>
                    <p>
                      For the first version, check-in requires an internet
                      connection. Payments received after sold-out inventory
                      holds are flagged for organiser review.
                    </p>
                    <Link className="text-link" href="/" target="_blank">
                      Preview the buyer experience <ArrowUpRight size={15} />
                    </Link>
                  </section>
                </div>
              )}
            </>
          )}
          <footer className="dashboard-footer">
            <span>CAVIC / ORGANISER WORKSPACE</span>
            <span>Make every gathering count.</span>
          </footer>
        </div>
      </div>
    </div>
  );
}
function Status({ value }: { value: string }) {
  return <span className={`status ${value}`}>{value}</span>;
}
function Stat({
  label,
  value,
  caption,
  icon: Icon,
}: {
  label: string;
  value: string;
  caption: string;
  icon: typeof Ticket;
}) {
  return (
    <section className="stat-card">
      <div>
        <span className="eyebrow">{label}</span>
        <Icon size={17} />
      </div>
      <strong>{value}</strong>
      <small>{caption}</small>
    </section>
  );
}
function SetupStep({
  done,
  number,
  label,
  onClick,
}: {
  done: boolean;
  number: string;
  label: string;
  onClick: () => void;
}) {
  return (
    <button className="setup-step" onClick={onClick}>
      <span>{done ? <Check size={15} /> : number}</span>
      {label}
      <ChevronRight size={15} />
    </button>
  );
}
function Empty({
  icon: Icon,
  title,
  text,
}: {
  icon: typeof Ticket;
  title: string;
  text: string;
}) {
  return (
    <div className="empty-state">
      <span>
        <Icon size={23} />
      </span>
      <h3>{title}</h3>
      <p>{text}</p>
    </div>
  );
}
function Connection({
  ready,
  name,
  text,
}: {
  ready: boolean;
  name: string;
  text: string;
}) {
  return (
    <div className="connection">
      <span>
        <strong>{name}</strong>
        <small>{text}</small>
      </span>
      <span className={`status ${ready ? "published" : "draft"}`}>
        {ready ? "Connected" : "Needs setup"}
      </span>
    </div>
  );
}
function EventRow({ event, onEdit }: { event: Event; onEdit: () => void }) {
  const sold = event.tickets.reduce((a, t) => a + t.sold, 0);
  const capacity = event.tickets
    .filter((t) => t.active)
    .reduce((a, t) => a + t.capacity, 0);
  return (
    <div className="event-row">
      <div className="event-thumbnail">
        <span>✳</span>
      </div>
      <div className="event-row-info">
        <div>
          <h3>{event.name}</h3>
          {event.is_sample ? (
            <span className="sample-label">SAMPLE</span>
          ) : null}
        </div>
        <p>
          {eventDate(event.starts_at, event.ends_at)} · {event.city}
        </p>
        <div className="inventory-track">
          <span
            style={{
              width: `${Math.min(100, capacity ? (sold / capacity) * 100 : 0)}%`,
            }}
          />
        </div>
        <small>
          {sold} / {capacity} tickets sold
        </small>
      </div>
      <Status value={event.status} />
      <button className="button secondary small" onClick={onEdit}>
        Manage <ChevronRight size={14} />
      </button>
    </div>
  );
}

type EditorTicket = {
  id?: string;
  name: string;
  description: string;
  price: number;
  capacity: number;
  active: boolean;
  valid_on: string;
};
const watInput = (iso: string) =>
  iso
    ? new Date(new Date(iso).getTime() + 3600000).toISOString().slice(0, 16)
    : "";
function EventEditor({
  event,
  initialTab,
  onClose,
  onSaved,
}: {
  event?: Event;
  initialTab: "details" | "fields";
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [tab, setTab] = useState<"details" | "tickets" | "fields">(initialTab);
  const [fields, setFields] = useState<FormField[]>(event?.fields || []);
  const [tickets, setTickets] = useState<EditorTicket[]>(
    event?.tickets
      .filter((t) => t.active)
      .map((t) => ({ ...t, active: Boolean(t.active) })) || [
      {
        name: "General admission",
        description: "",
        price: 0,
        capacity: 200,
        active: true,
        valid_on: "",
      },
    ],
  );
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  function patchField(i: number, patch: Partial<FormField>) {
    setFields((old) =>
      old.map((f, index) => (index === i ? { ...f, ...patch } : f)),
    );
  }
  function patchTicket(i: number, patch: Partial<EditorTicket>) {
    setTickets((old) =>
      old.map((t, index) => (index === i ? { ...t, ...patch } : t)),
    );
  }
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const values = new FormData(e.currentTarget);
    try {
      await api({
        action: "save_event",
        event: {
          id: event?.id,
          name: values.get("name"),
          slug: values.get("slug"),
          description: values.get("description"),
          venue: values.get("venue"),
          city: values.get("city"),
          category: values.get("category"),
          starts_at: values.get("starts_at")
            ? `${values.get("starts_at")}:00+01:00`
            : "",
          ends_at: values.get("ends_at")
            ? `${values.get("ends_at")}:00+01:00`
            : "",
          capacity: Number(values.get("capacity")),
          early_bird_until: values.get("early_bird_until")
            ? `${values.get("early_bird_until")}:00+01:00`
            : "",
          early_bird_percent: Number(values.get("early_bird_percent") || 0),
          status: values.get("status"),
          is_sample: values.get("is_sample") === "on",
          fields,
          tickets,
        },
      });
      await onSaved();
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "Could not save event.",
      );
    } finally {
      setBusy(false);
    }
  }
  const localDate = event?.starts_at
    ? new Date(new Date(event.starts_at).getTime() + 3600000)
        .toISOString()
        .slice(0, 16)
    : "";
  const localEnd = event?.ends_at
    ? new Date(new Date(event.ends_at).getTime() + 3600000)
        .toISOString()
        .slice(0, 16)
    : "";
  return (
    <>
      <button className="back-button" onClick={onClose}>
        <ArrowLeft size={16} />
        Back to workspace
      </button>
      <div className="page-title">
        <div>
          <span className="eyebrow">THE DETAILS MAKE THE DIFFERENCE</span>
          <h1>{event ? "Make it yours." : "A new experience."}</h1>
          <p>Event details, ticket options, and your registration form.</p>
        </div>
        {event && (
          <a
            className="button secondary"
            target="_blank"
            href={
              event.id === "cavic-2026"
                ? "/2026#tickets"
                : `/events/${event.slug}`
            }
          >
            Preview event <ArrowUpRight size={16} />
          </a>
        )}
      </div>
      <form ref={form} onSubmit={submit} className="event-editor">
        <div
          className="editor-tabs"
          role="tablist"
          aria-label="Event editor sections"
        >
          {(["details", "tickets", "fields"] as const).map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              className={tab === t ? "active" : ""}
              onClick={() => setTab(t)}
            >
              {t === "details"
                ? "01 / Event details"
                : t === "tickets"
                  ? "02 / Ticket types"
                  : "03 / Registration form"}
            </button>
          ))}
        </div>
        <div className="editor-section" hidden={tab !== "details"}>
          <section className="panel editor-panel">
            <h2>The essentials</h2>
            <div className="editor-grid">
              <label className="field full">
                Event name
                <input
                  name="name"
                  defaultValue={event?.name || ""}
                  required
                  minLength={3}
                  maxLength={120}
                />
              </label>
              <label className="field full">
                Event URL
                <input
                  name="slug"
                  defaultValue={event?.slug || ""}
                  required
                  pattern="[a-z0-9]+(-[a-z0-9]+)*"
                  maxLength={80}
                  placeholder="your-event-name"
                />
                <small>Lowercase letters, numbers, and hyphens.</small>
              </label>
              <label className="field full">
                Description
                <textarea
                  name="description"
                  defaultValue={event?.description || ""}
                  rows={5}
                  required
                  minLength={10}
                  maxLength={5000}
                />
              </label>
              <label className="field">
                Venue
                <input
                  name="venue"
                  defaultValue={event?.venue || ""}
                  placeholder="Confirm the festival venue"
                />
              </label>
              <label className="field">
                City
                <input
                  name="city"
                  defaultValue={event?.city || ""}
                  required
                  minLength={2}
                />
              </label>
              <label className="field">
                Start date & time (WAT)
                <input
                  type="datetime-local"
                  name="starts_at"
                  defaultValue={localDate}
                />
              </label>
              <label className="field">
                End date & time (WAT)
                <input
                  type="datetime-local"
                  name="ends_at"
                  defaultValue={localEnd}
                />
                <small>
                  Ticket sales stay open until this time. Leave blank to close
                  at the start.
                </small>
              </label>
              <label className="field">
                Total event capacity
                <input
                  type="number"
                  name="capacity"
                  min={1}
                  max={100000}
                  defaultValue={event?.capacity || 200}
                  required
                />
                <small>Shared across all ticket types.</small>
              </label>
              <label className="field">
                Category
                <input
                  name="category"
                  defaultValue={event?.category || "Creativity & technology"}
                  required
                />
              </label>
            </div>
          </section>
          <section className="panel editor-panel">
            <h2>Early-bird pricing</h2>
            <div className="editor-grid">
              <label className="field">
                Discount (%)
                <input
                  type="number"
                  name="early_bird_percent"
                  min={0}
                  max={90}
                  defaultValue={event?.early_bird_percent || 0}
                />
                <small>Taken off every ticket price. 0 turns it off.</small>
              </label>
              <label className="field">
                Ends (WAT)
                <input
                  type="datetime-local"
                  name="early_bird_until"
                  defaultValue={watInput(event?.early_bird_until || "")}
                />
                <small>Full prices apply automatically after this.</small>
              </label>
            </div>
          </section>
          <section className="panel editor-panel">
            <h2>Publishing</h2>
            <label className="field">
              Visibility
              <select name="status" defaultValue={event?.status || "draft"}>
                <option value="draft">Draft — private</option>
                <option value="published">Published — tickets on sale</option>
                <option value="archived">Archived — sales closed</option>
              </select>
            </label>
            <label className="check-field">
              <input
                name="is_sample"
                type="checkbox"
                defaultChecked={Boolean(event?.is_sample)}
              />
              Sample event (cannot accept payment)
            </label>
            <p className="muted">
              Drafts can be saved while details are pending. Publishing requires
              a future date, venue and priced tickets.
            </p>
          </section>
        </div>
        <section className="panel editor-panel" hidden={tab !== "tickets"}>
          <div className="panel-heading">
            <div>
              <h2>A ticket for every experience.</h2>
              <p className="muted">
                Prices are in NGN. The checkout uses prices saved here.
              </p>
            </div>
            <button
              className="button secondary small"
              type="button"
              disabled={tickets.length >= 20}
              onClick={() =>
                setTickets((old) => [
                  ...old,
                  {
                    name: "",
                    description: "",
                    price: 0,
                    capacity: 200,
                    active: true,
                    valid_on: "",
                  },
                ])
              }
            >
              <Plus size={15} />
              Add ticket type
            </button>
          </div>
          {tickets.map((ticket, i) => (
            <div className="ticket-editor-row" key={ticket.id || i}>
              <span className="row-number">
                {String(i + 1).padStart(2, "0")}
              </span>
              <div className="editor-grid">
                <label className="field">
                  Ticket name
                  <input
                    value={ticket.name}
                    onChange={(e) => patchTicket(i, { name: e.target.value })}
                  />
                </label>
                <label className="field">
                  Ticket description
                  <input
                    value={ticket.description}
                    onChange={(e) =>
                      patchTicket(i, { description: e.target.value })
                    }
                  />
                </label>
                <label className="field">
                  Price (₦)
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={ticket.price / 100}
                    onChange={(e) =>
                      patchTicket(i, {
                        price: Math.round(Number(e.target.value) * 100),
                      })
                    }
                  />
                </label>
                <label className="field">
                  Capacity
                  <input
                    type="number"
                    min={1}
                    value={ticket.capacity}
                    onChange={(e) =>
                      patchTicket(i, { capacity: Number(e.target.value) })
                    }
                  />
                </label>
                <label className="field">
                  Valid on (day pass)
                  <input
                    type="date"
                    value={ticket.valid_on || ""}
                    onChange={(e) => patchTicket(i, { valid_on: e.target.value })}
                  />
                  <small>Leave empty for a pass that works every day.</small>
                </label>
              </div>
              <button
                className="icon-button"
                type="button"
                aria-label={`Remove ticket type ${i + 1}`}
                disabled={tickets.length <= 1}
                onClick={() =>
                  setTickets((old) => old.filter((_, index) => i !== index))
                }
              >
                <Trash2 size={17} />
              </button>
            </div>
          ))}
          <p className="muted">
            Removing a ticket type closes new sales. Existing orders and issued
            tickets are retained.
          </p>
        </section>
        <section className="panel editor-panel" hidden={tab !== "fields"}>
          <div className="panel-heading">
            <div>
              <h2>Your buyer registration form.</h2>
              <p className="muted">
                These fields appear at checkout. One response is collected per
                order.
              </p>
            </div>
            <button
              className="button secondary small"
              type="button"
              disabled={fields.length >= 12}
              onClick={() =>
                setFields((old) => [
                  ...old,
                  {
                    id: crypto.randomUUID(),
                    label: "",
                    type: "text",
                    required: false,
                    options: [],
                  },
                ])
              }
            >
              <Plus size={15} />
              Add field
            </button>
          </div>
          <div className="locked-fields">
            <span>
              Full name <b>Always required</b>
            </span>
            <span>
              Email address <b>Always required</b>
            </span>
          </div>
          {fields.map((field, i) => (
            <div className="custom-field-row" key={field.id}>
              <span className="row-number">
                {String(i + 3).padStart(2, "0")}
              </span>
              <div className="custom-field-inputs">
                <div className="editor-grid">
                  <label className="field">
                    Field label
                    <input
                      value={field.label}
                      onChange={(e) => patchField(i, { label: e.target.value })}
                    />
                  </label>
                  <label className="field">
                    Field type
                    <select
                      value={field.type}
                      onChange={(e) =>
                        patchField(i, {
                          type: e.target.value as FormField["type"],
                        })
                      }
                    >
                      <option value="text">Text answer</option>
                      <option value="select">Dropdown</option>
                      <option value="checkbox">Checkbox</option>
                    </select>
                  </label>
                </div>
                {field.type === "select" && (
                  <label className="field">
                    Options (one per line)
                    <textarea
                      value={field.options.join("\n")}
                      rows={3}
                      onChange={(e) =>
                        patchField(i, { options: e.target.value.split("\n") })
                      }
                    />
                  </label>
                )}
                <label className="check-field">
                  <input
                    type="checkbox"
                    checked={field.required}
                    onChange={(e) =>
                      patchField(i, { required: e.target.checked })
                    }
                  />
                  Required field
                </label>
              </div>
              <button
                className="icon-button"
                type="button"
                aria-label={`Remove field ${i + 1}`}
                onClick={() =>
                  setFields((old) => old.filter((_, index) => i !== index))
                }
              >
                <Trash2 size={17} />
              </button>
            </div>
          ))}
          {!fields.length && (
            <p className="notice">
              A simple start: just name and email. Add fields when you need more
              information.
            </p>
          )}
        </section>
        {error && (
          <p role="alert" className="notice error">
            {error}
          </p>
        )}
        <div className="editor-save">
          <span>All sections save together.</span>
          <button className="button secondary" type="button" onClick={onClose}>
            Cancel
          </button>
          <button
            className="button"
            type="submit"
            disabled={busy}
            onClick={() => {
              if (form.current && !form.current.checkValidity())
                setTab("details");
            }}
          >
            {busy ? "Saving…" : "Save changes"}
            <Check size={17} />
          </button>
        </div>
      </form>
    </>
  );
}

function CheckIn({
  events,
  onSuccess,
}: {
  events: Event[];
  onSuccess: () => Promise<void>;
}) {
  const [eventId, setEventId] = useState(events[0]?.id || "");
  const [token, setToken] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [camera, setCamera] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const frame = useRef<number>(0);
  function stop() {
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    cancelAnimationFrame(frame.current);
    setCamera(false);
  }
  useEffect(
    () => () => {
      stream.current?.getTracks().forEach((t) => t.stop());
      cancelAnimationFrame(frame.current);
    },
    [],
  );
  async function admit(value: string) {
    stop();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const data = await api({
        action: "checkin",
        eventId,
        token: value.trim(),
      });
      setMessage(
        `Welcome, ${data.name}. ${data.ticketName} — checked in successfully.`,
      );
      setToken("");
      await onSuccess();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not validate ticket.");
    } finally {
      setBusy(false);
    }
  }
  async function start() {
    setError("");
    setMessage("");
    setCamera(true);
    try {
      const jsQR = (await import("jsqr")).default;
      stream.current = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment", width: { ideal: 640 } },
      });
      if (!video.current) {
        stop();
        return;
      }
      video.current.srcObject = stream.current;
      await video.current.play();
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
      function scan() {
        if (!video.current || !stream.current) return;
        if (video.current.readyState >= 2) {
          canvas.width = video.current.videoWidth;
          canvas.height = video.current.videoHeight;
          ctx.drawImage(video.current, 0, 0, canvas.width, canvas.height);
          const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const code = jsQR(pixels.data, pixels.width, pixels.height);
          if (code) {
            void admit(code.data);
            return;
          }
        }
        frame.current = requestAnimationFrame(scan);
      }
      scan();
    } catch {
      stop();
      setError(
        "Camera access was unavailable. Allow camera access on HTTPS, or paste the ticket token below.",
      );
    }
  }
  return (
    <div className="checkin-layout">
      <section className="panel scanner-panel">
        <label className="field">
          Event
          <select
            value={eventId}
            onChange={(e) => {
              stop();
              setEventId(e.target.value);
            }}
          >
            {events.map((e) => (
              <option key={e.id} value={e.id}>
                {e.name}
              </option>
            ))}
          </select>
        </label>
        <div className="scanner-frame">
          {camera ? (
            <video
              ref={video}
              muted
              playsInline
              aria-label="Ticket scanner camera"
            />
          ) : (
            <>
              <QrCode size={78} strokeWidth={1} />
              <h2>Ready to welcome guests.</h2>
              <p>Point your camera at the guest’s QR code.</p>
            </>
          )}
          <span className="scan-corner tl" />
          <span className="scan-corner tr" />
          <span className="scan-corner bl" />
          <span className="scan-corner br" />
        </div>
        <button
          className="button wide"
          disabled={busy || !eventId}
          onClick={camera ? stop : start}
        >
          <QrCode size={18} />
          {camera ? "Stop camera" : "Open camera scanner"}
        </button>
        {message && (
          <p role="status" className="notice success">
            {message}
          </p>
        )}
        {error && (
          <p role="alert" className="notice error">
            {error}
          </p>
        )}
      </section>
      <section className="panel manual-checkin">
        <span className="eyebrow">ANOTHER WAY IN</span>
        <h2>Using a handheld scanner?</h2>
        <p className="muted">
          Scan into this field, or paste the QR token. Each successful check-in
          admits one guest immediately.
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void admit(token);
          }}
        >
          <label className="field">
            Ticket token
            <textarea
              value={token}
              onChange={(e) => setToken(e.target.value)}
              required
              rows={4}
              placeholder="Paste or scan the ticket token…"
            />
          </label>
          <button className="button secondary wide" disabled={busy || !eventId}>
            Validate & check in <Check size={17} />
          </button>
        </form>
        <div className="notice">
          Check-in requires internet. Tickets from other events, altered codes,
          and previously used tickets are rejected.
        </div>
      </section>
    </div>
  );
}

function CompForm({
  events,
  onDone,
}: {
  events: Event[];
  onDone: (message: string) => Promise<void>;
}) {
  const usable = events.filter((e) => e.status !== "archived");
  const [open, setOpen] = useState(false);
  const [eventId, setEventId] = useState(usable[0]?.id || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const event = usable.find((e) => e.id === eventId);
  if (!usable.length) return null;
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const v = new FormData(e.currentTarget);
    try {
      await api({
        action: "create_comp",
        comp: {
          eventId,
          ticketTypeId: v.get("ticketTypeId"),
          quantity: Number(v.get("quantity")),
          name: v.get("name"),
          email: v.get("email"),
          note: v.get("note") || "",
        },
      });
      setOpen(false);
      await onDone("Guest tickets issued and emailed.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not issue tickets.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel">
      <div className="panel-heading">
        <div>
          <h2>Guest tickets</h2>
          <p className="muted">
            Free tickets for partners, press and speakers. They use capacity
            but are not counted as sales.
          </p>
        </div>
        <button className="button secondary small" type="button" onClick={() => setOpen(!open)}>
          {open ? <X size={15} /> : <Plus size={15} />}
          {open ? "Close" : "Add guest tickets"}
        </button>
      </div>
      {open && (
        <form onSubmit={submit}>
          <div className="editor-grid">
            <label className="field">
              Event
              <select value={eventId} onChange={(e) => setEventId(e.target.value)}>
                {usable.map((e) => (
                  <option key={e.id} value={e.id}>{e.name}</option>
                ))}
              </select>
            </label>
            <label className="field">
              Ticket
              <select name="ticketTypeId" required>
                {event?.tickets
                  .filter((t) => t.active)
                  .map((t) => (
                    <option key={t.id} value={t.id} disabled={!t.available}>
                      {t.name} ({t.available} left)
                    </option>
                  ))}
              </select>
            </label>
            <label className="field">
              Guest name
              <input name="name" required minLength={2} maxLength={100} />
            </label>
            <label className="field">
              Guest email
              <input name="email" type="email" required maxLength={200} />
              <small>Tickets are emailed here.</small>
            </label>
            <label className="field">
              Number of tickets
              <input name="quantity" type="number" min={1} max={50} defaultValue={1} required />
            </label>
            <label className="field">
              Note (optional)
              <input name="note" maxLength={300} placeholder="e.g. Daily Trust press" />
            </label>
          </div>
          {error && <p role="alert" className="notice error">{error}</p>}
          <button className="button" disabled={busy}>
            {busy ? "Issuing…" : "Issue tickets"} <Check size={16} />
          </button>
        </form>
      )}
    </section>
  );
}
function PromoCodes({
  events,
  promos,
  onSaved,
}: {
  events: Event[];
  promos: DashboardData["promos"];
  onSaved: (message: string) => Promise<void>;
}) {
  const [eventId, setEventId] = useState(events[0]?.id || "");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const eventName = (id: string) => events.find((e) => e.id === id)?.name || id;
  async function save(promo: object, message: string, key: string) {
    setBusy(key);
    setError("");
    try {
      await api({ action: "save_promo", promo });
      await onSaved(message);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the code.");
    } finally {
      setBusy("");
    }
  }
  return (
    <>
      <section className="panel">
        <div className="panel-heading">
          <h2>New code</h2>
          <Percent size={19} />
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const v = new FormData(e.currentTarget);
            const form = e.currentTarget;
            save(
              {
                eventId,
                code: v.get("code"),
                percent: Number(v.get("percent")),
                max_uses: Number(v.get("max_uses") || 0),
                expires_at: v.get("expires_at") ? `${v.get("expires_at")}:00+01:00` : "",
                active: true,
              },
              "Promo code created.",
              "new",
            ).then(() => form.reset());
          }}
        >
          <div className="editor-grid">
            <label className="field">
              Event
              <select value={eventId} onChange={(e) => setEventId(e.target.value)}>
                {events.map((e) => (
                  <option key={e.id} value={e.id}>{e.name}</option>
                ))}
              </select>
            </label>
            <label className="field">
              Code
              <input name="code" required minLength={3} maxLength={40} pattern="[A-Za-z0-9_-]+" placeholder="PRESS2027" />
            </label>
            <label className="field">
              Discount (%)
              <input name="percent" type="number" min={1} max={90} defaultValue={10} required />
            </label>
            <label className="field">
              Maximum uses
              <input name="max_uses" type="number" min={0} defaultValue={0} />
              <small>0 means no limit. Each order counts as one use.</small>
            </label>
            <label className="field">
              Expires (WAT, optional)
              <input name="expires_at" type="datetime-local" />
            </label>
          </div>
          {error && <p role="alert" className="notice error">{error}</p>}
          <button className="button" disabled={busy === "new"}>
            {busy === "new" ? "Saving…" : "Create code"} <Check size={16} />
          </button>
        </form>
      </section>
      <section className="panel">
        <div className="panel-heading">
          <h2>
            All codes <span className="count-badge">{promos.length}</span>
          </h2>
        </div>
        {!promos.length ? (
          <Empty icon={Percent} title="No promo codes yet." text="Codes you create appear here with how often they’ve been used." />
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Discount</th>
                  <th>Used</th>
                  <th>Expires</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {promos.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <strong>{p.code}</strong>
                      <small>{eventName(p.event_id)}</small>
                    </td>
                    <td>{p.percent}%</td>
                    <td>
                      {p.used}
                      {p.max_uses ? ` of ${p.max_uses}` : ""}
                    </td>
                    <td>{p.expires_at ? eventDate(p.expires_at) : "Never"}</td>
                    <td>
                      <Status value={p.active ? "published" : "archived"} />
                    </td>
                    <td>
                      <div className="order-actions">
                        <button
                          disabled={busy === p.id}
                          onClick={() =>
                            save(
                              {
                                id: p.id,
                                eventId: p.event_id,
                                code: p.code,
                                percent: p.percent,
                                max_uses: p.max_uses,
                                expires_at: p.expires_at,
                                active: !p.active,
                              },
                              p.active ? "Code switched off." : "Code switched on.",
                              p.id,
                            )
                          }
                        >
                          {p.active ? "Switch off" : "Switch on"}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
const roleText: Record<Role, string> = {
  admin: "Admin: everything, including events, refunds and the team",
  manager: "Manager: orders, guest tickets, promo codes and check-in",
  door: "Door: ticket scanning only",
};
function Newsletter({
  count,
  sent,
  emailReady,
  onSaved,
}: {
  count: number;
  sent: DashboardData["newsletters"];
  emailReady: boolean;
  onSaved: (message: string) => Promise<void>;
}) {
  const empty = { subject: "", body: "", buttonLabel: "", buttonLink: "" };
  const [draft, setDraft] = useState(empty);
  const [busy, setBusy] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const change = (key: keyof typeof empty) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    setDraft({ ...draft, [key]: e.target.value });
    setConfirming(false);
  };
  async function send(test: boolean) {
    if (busy) return;
    setBusy(test ? "test" : "all");
    setError("");
    setMessage("");
    try {
      if (!test) {
        // Copy new contacts to Resend in steps (each request does about 40 seconds of work).
        for (let step = 0; step < 50; step++) {
          const prep = await api({ action: "prepare_newsletter_list" });
          if (!prep.remaining) break;
          setMessage(`Preparing the list in Resend: ${prep.remaining} contacts still to copy…`);
        }
      }
      const result = await api({ action: test ? "send_test_newsletter" : "send_newsletter", newsletter: draft });
      if (test) setMessage(`Test sent to ${result.to}. Check it looks right, then send it to everyone.`);
      else {
        setDraft(empty);
        await onSaved(
          `Newsletter sent to ${result.recipients} people.` +
            (result.unsubscribed ? ` ${result.unsubscribed} who had unsubscribed were removed from the list.` : ""),
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send.");
    } finally {
      setBusy("");
      setConfirming(false);
    }
  }
  const complete = draft.subject.trim().length >= 3 && draft.body.trim().length >= 10;
  return (
    <section className="panel">
      <div className="panel-heading">
        <h2>Write a newsletter</h2>
        <Mail size={19} />
      </div>
      <div style={{ padding: "18px 23px", display: "grid", gap: 14 }}>
        {!emailReady && (
          <p className="notice">
            Sending needs Resend set up first: verify the sending domain and save a sender under Setup → Email sending. You can still collect
            sign-ups and download the list.
          </p>
        )}
        <label className="field">
          Subject
          <input value={draft.subject} onChange={change("subject")} maxLength={150} placeholder="The Cavic 2027 open call is live" />
        </label>
        <label className="field">
          Message
          <textarea
            value={draft.body}
            onChange={change("body")}
            rows={10}
            maxLength={20000}
            placeholder={"Hello,\n\nWrite your news here. Leave an empty line between paragraphs. Links starting with https:// become clickable."}
          />
          <small>An unsubscribe link and the CAVIC address are added at the bottom automatically.</small>
        </label>
        <div className="editor-grid">
          <label className="field">
            Button text (optional)
            <input value={draft.buttonLabel} onChange={change("buttonLabel")} maxLength={60} placeholder="Buy tickets" />
          </label>
          <label className="field">
            Button link
            <input value={draft.buttonLink} onChange={change("buttonLink")} maxLength={500} placeholder="https://www.cavicfestival.africa/tickets" />
          </label>
        </div>
        {error && <p role="alert" className="notice error">{error}</p>}
        {message && <p role="status" className="notice success">{message}</p>}
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <button className="button secondary" disabled={!emailReady || !complete || !!busy} onClick={() => send(true)}>
            {busy === "test" ? "Sending test…" : "Send me a test"}
          </button>
          {!confirming ? (
            <button className="button" disabled={!emailReady || !complete || !count || !!busy} onClick={() => setConfirming(true)}>
              Send to {count} {count === 1 ? "person" : "people"}
            </button>
          ) : (
            <>
              <button className="button" disabled={!!busy} onClick={() => send(false)}>
                {busy === "all" ? "Sending…" : `Yes, send to ${count} now`}
              </button>
              <button className="button secondary" disabled={!!busy} onClick={() => setConfirming(false)}>
                Cancel
              </button>
            </>
          )}
        </div>
        {confirming && (
          <p className="muted" style={{ margin: 0 }}>
            A sent newsletter can’t be recalled. Send yourself a test first if you haven’t.
          </p>
        )}
      </div>
      {sent.length > 0 && (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Sent</th>
                <th>Subject</th>
                <th>Recipients</th>
                <th>By</th>
              </tr>
            </thead>
            <tbody>
              {sent.map((n) => (
                <tr key={n.id}>
                  <td>
                    {new Date(n.sent_at).toLocaleString("en-NG", {
                      day: "numeric",
                      month: "short",
                      year: "numeric",
                      hour: "numeric",
                      minute: "2-digit",
                      timeZone: "Africa/Lagos",
                    })}
                  </td>
                  <td>{n.subject}</td>
                  <td>{n.recipients}</td>
                  <td>{n.sent_by}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
function MailingList({
  subscribers,
  newsletters,
  canSend,
  emailReady,
  onSaved,
}: {
  subscribers: DashboardData["subscribers"];
  newsletters: DashboardData["newsletters"];
  canSend: boolean;
  emailReady: boolean;
  onSaved: (message: string) => Promise<void>;
}) {
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const needle = query.trim().toLowerCase();
  const shown = subscribers.filter(
    (s) => !needle || s.email.includes(needle) || s.name.toLowerCase().includes(needle) || s.phone.includes(needle),
  );
  const sources: Record<string, string> = { home: "Home page", "festival-2027": "2027 page" };
  const receiving = subscribers.filter((s) => s.newsletter).length;
  async function remove(email: string) {
    if (busy) return;
    setBusy(email);
    setError("");
    try {
      await api({ action: "remove_subscriber", email });
      await onSaved(`${email} was removed from the mailing list.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove.");
    } finally {
      setBusy("");
    }
  }
  return (
    <>
    {canSend && <Newsletter count={receiving} sent={newsletters} emailReady={emailReady} onSaved={onSaved} />}
    <section className="panel">
      <div className="panel-heading">
        <h2>
          Contacts <span className="count-badge">{subscribers.length}</span>
          {receiving !== subscribers.length && (
            <span className="muted" style={{ fontWeight: 400, marginLeft: 8 }}>{receiving} receive newsletters</span>
          )}
        </h2>
        <a className="button secondary small" href="/api/admin/subscribers">
          <ArrowDownToLine size={15} /> Download CSV
        </a>
      </div>
      <div style={{ padding: "18px 23px", display: "grid", gap: 14 }}>
      <p className="muted" style={{ margin: 0 }}>
        People join from the sign-up boxes on the home page and the 2027 page. Every newsletter has an unsubscribe link; people
        who use it leave this list the next time a newsletter is sent. If someone asks you directly, remove them here.
      </p>
      {error && <p role="alert" className="notice error">{error}</p>}
      {subscribers.length > 0 && (
        <label className="field">
          Search
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a name, email or phone number" />
        </label>
      )}
      </div>
      {!subscribers.length ? (
        <Empty icon={Mail} title="No sign-ups yet." text="New sign-ups from the website appear here straight away." />
      ) : (
        <>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Email</th>
                  <th>Phone</th>
                  <th>Signed up</th>
                  <th>From</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {shown.map((s) => (
                  <tr key={s.email}>
                    <td>{s.name || "—"}</td>
                    <td>{s.email}</td>
                    <td>{s.phone || "—"}</td>
                    <td>{new Date(s.created_at).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Lagos" })}</td>
                    <td>
                      {sources[s.source] || s.source}
                      {!s.newsletter && <small className="muted" style={{ display: "block" }}>No newsletters</small>}
                    </td>
                    <td>
                      <div className="order-actions">
                        <button disabled={busy === s.email} onClick={() => remove(s.email)}>
                          {busy === s.email ? "Removing…" : "Remove"}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
    {canSend && <ImportContacts onSaved={onSaved} />}
    </>
  );
}
function ImportContacts({ onSaved }: { onSaved: (message: string) => Promise<void> }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function run() {
    if (busy || !text.trim()) return;
    setBusy(true);
    setError("");
    try {
      const r = await api({ action: "import_subscribers", text });
      setText("");
      await onSaved(
        `Imported ${r.added} new contacts and updated ${r.updated}.` +
          (r.skipped ? ` ${r.skipped} rows were skipped because the email address was not valid.` : ""),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not import.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel">
      <div className="panel-heading">
        <h2>Import contacts</h2>
        <ArrowDownToLine size={19} />
      </div>
      <div style={{ padding: "18px 23px", display: "grid", gap: 14 }}>
        <p className="muted" style={{ margin: 0 }}>
          Paste rows from a spreadsheet, or choose a CSV file. The first row must name the columns: <b>email</b> (required),
          and optionally <b>name</b>, <b>phone</b>, <b>source</b>, <b>signed_up</b> (YYYY-MM-DD) and <b>newsletter</b> (yes or
          no). People already on the list keep their details; empty ones are filled in. Only import people who gave you their
          details for CAVIC events.
        </p>
        <label className="field">
          CSV file
          <input
            type="file"
            accept=".csv,text/csv,.tsv,text/tab-separated-values"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (file) setText(await file.text());
            }}
          />
        </label>
        <label className="field">
          Or paste here
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={6}
            placeholder={"email\tname\tphone\tsource\nada@example.com\tAda Obi\t+2348000000000\tArt showcase 2022"}
          />
          {text && <small>{Math.max(0, text.trim().split(/\n/).length - 1)} rows ready to import.</small>}
        </label>
        {error && <p role="alert" className="notice error">{error}</p>}
        <div>
          <button className="button" disabled={busy || !text.trim()} onClick={run}>
            {busy ? "Importing…" : "Import contacts"}
          </button>
        </div>
      </div>
    </section>
  );
}
function Team({
  staff,
  onSaved,
}: {
  staff: DashboardData["staff"];
  onSaved: (message: string) => Promise<void>;
}) {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  async function save(member: object, message: string, key: string) {
    setBusy(key);
    setError("");
    try {
      await api({ action: "save_staff", staff: member });
      await onSaved(message);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save.");
      return false;
    } finally {
      setBusy("");
    }
  }
  return (
    <>
      <section className="panel">
        <div className="panel-heading">
          <h2>Add a person</h2>
          <UserCog size={19} />
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const form = e.currentTarget;
            const v = new FormData(form);
            save(
              {
                name: v.get("name"),
                email: v.get("email"),
                role: v.get("role"),
                password: v.get("password"),
                active: true,
              },
              "Account created. Share the password with them privately.",
              "new",
            ).then((ok) => ok && form.reset());
          }}
        >
          <div className="editor-grid">
            <label className="field">
              Name
              <input name="name" required minLength={2} maxLength={100} />
            </label>
            <label className="field">
              Email
              <input name="email" type="email" required maxLength={200} />
            </label>
            <label className="field">
              Access
              <select name="role" defaultValue="door">
                {(["door", "manager", "admin"] as Role[]).map((r) => (
                  <option key={r} value={r}>{roleText[r]}</option>
                ))}
              </select>
            </label>
            <label className="field">
              Starting password
              <input name="password" type="text" required minLength={12} maxLength={256} autoComplete="off" />
              <small>At least 12 characters.</small>
            </label>
          </div>
          {error && <p role="alert" className="notice error">{error}</p>}
          <button className="button" disabled={busy === "new"}>
            {busy === "new" ? "Saving…" : "Create account"} <Check size={16} />
          </button>
        </form>
      </section>
      <section className="panel">
        <div className="panel-heading">
          <h2>
            Team <span className="count-badge">{staff.length}</span>
          </h2>
          <span className="muted">The festival owner account is set in Vercel and always has full access.</span>
        </div>
        {!staff.length ? (
          <Empty icon={UserCog} title="Just you so far." text="Add door volunteers and managers so everyone signs in with their own account." />
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Person</th>
                  <th>Access</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {staff.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <strong>{s.name}</strong>
                      <small>{s.email}</small>
                    </td>
                    <td>
                      <select
                        aria-label={`Access for ${s.name}`}
                        value={s.role}
                        disabled={busy === s.id}
                        onChange={(e) =>
                          save({ ...s, active: Boolean(s.active), role: e.target.value, password: "" }, "Access updated.", s.id)
                        }
                      >
                        {(["door", "manager", "admin"] as Role[]).map((r) => (
                          <option key={r} value={r}>{r}</option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <Status value={s.active ? "published" : "archived"} />
                    </td>
                    <td>
                      <div className="order-actions">
                        <button
                          disabled={busy === s.id}
                          onClick={() =>
                            save({ ...s, active: !s.active, password: "" }, s.active ? "Account switched off." : "Account switched on.", s.id)
                          }
                        >
                          {s.active ? "Switch off" : "Switch on"}
                        </button>
                        <button
                          disabled={busy === s.id}
                          onClick={() => {
                            const password = window.prompt(`New password for ${s.name} (at least 12 characters):`);
                            if (password)
                              save({ ...s, active: Boolean(s.active), password }, "Password changed. They’ll need to sign in again.", s.id);
                          }}
                        >
                          Reset password
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}

type EmailDomainInfo = {
  name: string;
  status: string;
  records: { record: string; name: string; type: string; status: string; value: string; priority?: number }[];
};
type EmailSetupInfo = {
  key: boolean;
  fromEnvironment: boolean;
  sender: string;
  domains: { name: string; domain: EmailDomainInfo | null }[];
  problem?: string;
};
const emailStatusText: Record<string, string> = {
  verified: "Verified",
  pending: "Checking DNS",
  not_started: "Not checked yet",
  failed: "Check failed",
  temporary_failure: "Temporarily failing",
  partially_verified: "Partly verified",
  partially_failed: "Partly failed",
};
/** Sets up ticket and newsletter email from the dashboard, without the server environment. */
function EmailSetupPanel({ onSaved }: { onSaved: () => Promise<void> }) {
  const [info, setInfo] = useState<EmailSetupInfo | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  async function run(body: object, label: string) {
    setBusy(label);
    setError("");
    try {
      setInfo(await api(body));
      if (label === "save") await onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Please try again.");
    } finally {
      setBusy("");
    }
  }
  useEffect(() => {
    api({ action: "email_setup" }).then(setInfo, (e) =>
      setError(e instanceof Error ? e.message : "Resend could not be reached."),
    );
  }, []);
  const verifiedDomains = (info?.domains || [])
    .filter((d) => d.domain?.status === "verified")
    .map((d) => d.name);
  return (
    <section className="panel">
      <div className="panel-heading">
        <h2>Email sending</h2>
        <Mail size={19} />
      </div>
      <div style={{ padding: "18px 23px 20px", display: "grid", gap: 14 }}>
        {!info && !error && <p className="muted">Checking with Resend…</p>}
        {info && (
          <>
            {info.domains.map(({ name, domain }) => {
              const ok = domain?.status === "verified";
              return (
                <div key={name} style={{ display: "grid", gap: 8 }}>
                  <div className="connection" style={{ padding: 0, border: 0 }}>
                    <span>
                      <strong>{name}</strong>
                      <small>
                        {domain
                          ? emailStatusText[domain.status] || domain.status
                          : "Not added to Resend"}
                      </small>
                    </span>
                    <span className={`status ${ok ? "published" : "draft"}`}>
                      {ok ? "Verified" : "Not yet"}
                    </span>
                  </div>
                  {domain && !ok && (
                    <div style={{ fontSize: 12, overflowWrap: "anywhere" }} className="muted">
                      DNS records for {name}:
                      <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>
                        {domain.records.map((r) => (
                          <li key={r.record + r.name + r.type}>
                            {r.type} <strong>{r.name}</strong>
                            {r.priority !== undefined ? ` (priority ${r.priority})` : ""}: {r.value}{" "}
                            · {emailStatusText[r.status] || r.status}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {info.key && !domain && (
                    <button
                      className="button secondary"
                      disabled={!!busy}
                      onClick={() => run({ action: "add_email_domain", domain: name }, `add-${name}`)}
                    >
                      {busy === `add-${name}` ? "Adding…" : `Add ${name} to Resend`}
                    </button>
                  )}
                  {info.key && domain && !ok && (
                    <button
                      className="button secondary"
                      disabled={!!busy}
                      onClick={() => run({ action: "verify_email_domain", domain: name }, `verify-${name}`)}
                    >
                      {busy === `verify-${name}` ? "Checking…" : "Check now"}
                    </button>
                  )}
                </div>
              );
            })}
            <div className="connection" style={{ padding: 0, border: 0 }}>
              <span>
                <strong>Sender</strong>
                <small>{info.sender || "Not set yet"}</small>
              </span>
              <span className={`status ${info.sender ? "published" : "draft"}`}>
                {info.sender ? "Set" : "Needs setup"}
              </span>
            </div>
            {info.problem && <p className="notice">{info.problem}</p>}
            {verifiedDomains.length > 0 && !info.fromEnvironment && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  run(
                    {
                      action: "save_email_sender",
                      name: f.get("name"),
                      local: f.get("local"),
                      domain: f.get("domain"),
                    },
                    "save",
                  );
                }}
                style={{ display: "grid", gap: 10 }}
              >
                <label className="field">
                  Sender name
                  <input name="name" defaultValue="Cavic Festival" maxLength={60} required />
                </label>
                <label className="field">
                  Sender address
                  <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <input name="local" defaultValue="tickets" maxLength={40} required style={{ flex: 1 }} />
                    <select name="domain" defaultValue={verifiedDomains[0]} key={verifiedDomains.join()}>
                      {verifiedDomains.map((d) => (
                        <option key={d} value={d}>@{d}</option>
                      ))}
                    </select>
                  </span>
                </label>
                <button className="button" disabled={!!busy}>
                  {busy === "save" ? "Saving…" : info.sender ? "Update sender" : "Save sender"}
                </button>
              </form>
            )}
            <p className="muted" style={{ fontSize: 13, margin: 0 }}>
              After adding DNS records, Check now asks Resend to look again. New records
              can take up to a few hours to be seen.
            </p>
          </>
        )}
        {error && (
          <p role="alert" className="notice error">
            {error}
          </p>
        )}
      </div>
    </section>
  );
}
