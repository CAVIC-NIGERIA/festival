import type { Metadata } from "next";
import { Checkout } from "@/components/ticketing/checkout";
import { eventById } from "@/lib/ticketing/db";
import { currentUser } from "@/lib/ticketing/http";
import { paymentsReady } from "@/lib/ticketing/paystack";
import { emailReady } from "@/lib/ticketing/email";
import { siteFooter, siteNav, siteStyle } from "./chrome";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
    title: "Tickets · Cavic Festival 2027",
    description:
        "Tickets for Cavic Festival of Creativity and Technology 2027, Realms Reimagined, 4–6 November 2027 in Abuja: day passes, student day passes and VIP passes.",
};

const faq: [string, string][] = [
    ["How do I get in?", "Show the QR code from your email or your order page, on your phone or printed. Each ticket admits one person. Day passes work on their own day; the VIP pass works once on each of the three festival days."],
    ["Which ticket do I need?", "A day pass covers one festival day of your choice. The VIP pass covers all three days. Student day passes need a valid student ID at the entrance."],
    ["When do early-bird prices end?", "Early-bird prices run until 31 August 2027, 23:59 in Abuja. Full prices apply after that."],
    ["Can I buy for friends?", "Yes. Choose up to 10 tickets in one order. Each ticket has its own QR code, so you can forward them; each code admits one person."],
    ["Can't find your tickets?", "After paying you are taken to your private order page, where you can view and print your tickets. Keep that link. If you lose it, write to submissions@cavicfestival.africa with the email you used."],
    ["Something wrong with my order?", "Write to submissions@cavicfestival.africa with your order reference and we'll help."],
];

export default async function TicketsPage() {
    const found = await eventById("cavic-2027").catch(() => undefined);
    // Until Cavic 2027 is published, only signed-in organisers see its passes and prices.
    const visible = found && (found.status === "published" || (await currentUser().catch(() => undefined)));
    const event = visible ? found : undefined;
    return (
        <div className="redesign-page">
            {/* eslint-disable-next-line @next/next/no-page-custom-font */}
            <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&family=Inter:wght@400;500;600&display=swap" precedence="default" />
            <style dangerouslySetInnerHTML={{ __html: siteStyle + ".redesign-page{background:#fff;color:var(--ink);color-scheme:light}.redesign-page .cavic-ticketing{max-width:560px;margin:0 auto}" }} />
            <div dangerouslySetInnerHTML={{ __html: siteNav }} />
            <section className="navy tk-hero">
                <div className="tk-hero-in">
                    <span className="kick">Tickets · Cavic Festival 2027</span>
                    <h1>Realms Reimagined</h1>
                    <p className="tk-when"><span>4–6 November 2027</span><span>Wuse II, Abuja</span></p>
                    <p className="lead" style={{ color: "#E6EBF5", margin: 0 }}>
                        Three days of exhibitions, immersive installations, talks and performances where art and technology meet. Day passes, student day passes and a VIP pass for all three days.
                    </p>
                </div>
            </section>
            <section className="sec" id="shop" aria-label="Choose your tickets">
                <div className="cavic-ticketing">
                    {event ? (
                        <Checkout event={event} ready={paymentsReady()} deliveryReady={await emailReady()} />
                    ) : (
                        <div className="booking-card">
                            <span className="eyebrow">CAVIC FESTIVAL 2027</span>
                            <h2>Tickets opening soon.</h2>
                            <p className="muted">
                                We’re preparing ticket sales for 4–6 November 2027. Join the mailing list on the{" "}
                                <a href="/festival-2027.html#updates">2027 page</a> to hear when they open, or write to
                                submissions@cavicfestival.africa.
                            </p>
                        </div>
                    )}
                </div>
            </section>
            <section className="sec pale" id="faq">
                <h2 style={{ marginBottom: 20 }}>Good to know</h2>
                <div className="tk-faq">
                    {faq.map(([q, a], i) => (
                        <details key={q} open={i === 0}>
                            <summary>{q}</summary>
                            <p>{a}</p>
                        </details>
                    ))}
                </div>
            </section>
            <div dangerouslySetInnerHTML={{ __html: siteFooter }} />
        </div>
    );
}
