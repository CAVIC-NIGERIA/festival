import Image from "@/components/cms/CmsImage";
import { Checkout } from "@/components/ticketing/checkout";
import { eventDate, type Event } from "@/lib/ticketing/types";

import type { defaults } from "@/lib/cms/defaults";

type Content = typeof defaults["edition:2027"];
type Ticketing = {
    event: Event | null;
    ready: boolean;
    deliveryReady: boolean;
    open: boolean;
};

export default function EditionContent({
    content,
    ticketing,
    preview = false,
}: {
    content: Content;
    ticketing?: Ticketing;
    preview?: boolean;
}) {
    const event = ticketing?.event;
    const when = event?.starts_at ? eventDate(event.starts_at, event.ends_at) : content.eyebrow;
    return (
        <div className="container mx-auto px-4 py-12 lg:py-20">
            <div className="max-w-6xl mx-auto">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 items-center mb-16">
                    {/* Poster, or a typographic panel until the 2027 artwork is uploaded */}
                    {content.poster ? (
                        <div className="rounded-2xl overflow-hidden shadow-2xl border border-zinc-200 dark:border-zinc-800">
                            <Image
                                src={content.poster}
                                alt={content.posterAlt}
                                width={1080}
                                height={1280}
                                sizes="(min-width: 1024px) 552px, calc(100vw - 32px)"
                                className="h-auto w-full"
                                priority
                            />
                        </div>
                    ) : (
                        <div
                            aria-hidden="true"
                            className="flex aspect-[27/32] flex-col justify-between rounded-2xl bg-gradient-to-br from-zinc-950 via-zinc-900 to-orange-700 p-8 text-white shadow-2xl sm:p-12"
                        >
                            <span className="text-sm font-semibold tracking-[0.3em] text-orange-300">CAVIC · ABUJA</span>
                            <div>
                                <div className="text-7xl font-bold tracking-tight sm:text-8xl">2027</div>
                                <div className="mt-4 text-2xl font-semibold sm:text-3xl">{content.theme}</div>
                            </div>
                            <span className="text-lg text-zinc-300">{content.eyebrow}</span>
                        </div>
                    )}

                    <div className="flex flex-col justify-center">
                        <div className="inline-block px-4 py-1.5 bg-orange-100 dark:bg-orange-900/30 text-orange-600 dark:text-orange-400 text-sm font-semibold rounded-full mb-6 w-fit">
                            {content.eyebrow}
                        </div>
                        <h1 className="text-4xl lg:text-5xl font-bold text-zinc-900 dark:text-white mb-6 tracking-tight">
                            {content.title}
                        </h1>
                        <p className="text-lg text-zinc-600 dark:text-zinc-400 mb-6 leading-relaxed">
                            {content.intro}
                        </p>
                        <p className="text-zinc-600 dark:text-zinc-400 mb-8 leading-relaxed">
                            {content.audience}
                        </p>

                        <div className="grid grid-cols-2 gap-4 mb-8">
                            <div className="bg-zinc-50 dark:bg-zinc-900/50 p-4 rounded-xl border border-zinc-100 dark:border-zinc-800">
                                <div className="text-sm text-zinc-500 dark:text-zinc-400 mb-1">Location</div>
                                <div className="font-semibold text-zinc-900 dark:text-white">{content.location}</div>
                            </div>
                            <div className="bg-zinc-50 dark:bg-zinc-900/50 p-4 rounded-xl border border-zinc-100 dark:border-zinc-800">
                                <div className="text-sm text-zinc-500 dark:text-zinc-400 mb-1">Status</div>
                                <div className="font-semibold text-orange-600 dark:text-orange-500">
                                    {ticketing?.open ? "Tickets on sale" : "Tickets opening soon"}
                                </div>
                            </div>
                        </div>

                        <a
                            href="#tickets"
                            className="mb-6 inline-flex w-fit items-center justify-center rounded-lg bg-orange-600 px-8 py-4 font-semibold text-white shadow-sm transition-colors hover:bg-orange-700"
                        >
                            {content.ticketsButton}
                        </a>

                        <div className="flex flex-wrap gap-3">
                            <a
                                href="/2026"
                                className="text-sm text-zinc-500 hover:text-orange-600 dark:text-zinc-400 dark:hover:text-orange-500 transition-colors"
                            >
                                View 2026 Festival →
                            </a>
                            <a
                                href="/festival/2025"
                                className="text-sm text-zinc-500 hover:text-orange-600 dark:text-zinc-400 dark:hover:text-orange-500 transition-colors"
                            >
                                View 2025 Festival →
                            </a>
                        </div>
                    </div>
                </div>

                <section
                    id="tickets"
                    aria-labelledby="tickets-heading"
                    className="mb-16 scroll-mt-28 rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-950 sm:p-8 lg:p-12"
                >
                    <div className="mb-8 text-center">
                        <h2
                            id="tickets-heading"
                            className="mb-3 text-3xl font-bold text-zinc-900 dark:text-white lg:text-4xl"
                        >
                            {content.ticketsTitle}
                        </h2>
                        <p className="mx-auto max-w-2xl text-lg leading-relaxed text-zinc-600 dark:text-zinc-400">
                            {content.ticketsDescription}
                        </p>
                    </div>
                    <div className="cavic-ticketing festival-booking">
                        <div className="festival-booking-story">
                            <span className="eyebrow">{content.theme.toUpperCase()}</span>
                            <h3>{content.themeHeadline}</h3>
                            <p>{content.themeText}</p>
                            <div className="festival-booking-facts">
                                <span>
                                    <strong>{content.location}</strong>Creativity meets community
                                </span>
                                <span>
                                    <strong>{when}</strong>
                                    {event?.venue || "Festival venue to be announced"}
                                </span>
                            </div>
                            <div className="festival-booking-art" aria-hidden="true">✳</div>
                        </div>
                        {preview ? (
                            <div className="booking-card">
                                <span className="eyebrow">CAVIC FESTIVAL 2027</span>
                                <h2>Ticket checkout</h2>
                                <p className="muted">Ticket checkout is available on the published page.</p>
                            </div>
                        ) : event && ticketing ? (
                            <Checkout event={event} ready={ticketing.ready} deliveryReady={ticketing.deliveryReady} />
                        ) : (
                            <div className="booking-card">
                                <span className="eyebrow">CAVIC FESTIVAL 2027</span>
                                <h2>Tickets opening soon.</h2>
                                <p className="muted">
                                    We’re preparing ticket sales. Check back soon or contact
                                    submissions@cavicfestival.africa.
                                </p>
                            </div>
                        )}
                    </div>
                </section>

                <section className="bg-gradient-to-br from-orange-500 to-orange-600 rounded-2xl p-8 lg:p-12 text-center text-white shadow-xl">
                    <h2 className="text-3xl lg:text-4xl font-bold mb-4">{content.registrationTitle}</h2>
                    <p className="text-lg text-orange-100 mb-8 max-w-2xl mx-auto">{content.registrationDescription}</p>
                    <a
                        href={content.registrationLink}
                        {...(content.registrationLink.startsWith("http") ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                        className="inline-block px-8 py-4 bg-white text-orange-600 font-semibold rounded-lg hover:bg-orange-50 transition-colors shadow-lg hover:shadow-xl transform hover:-translate-y-0.5 duration-200"
                    >
                        {content.registrationButton}
                    </a>
                    <p className="text-sm text-orange-200 mt-6">{content.registrationNote}</p>
                </section>
            </div>
        </div>
    );
}
