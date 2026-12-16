import type { Metadata } from "next";
import EditionContent from "./EditionContent";
import { getPublished } from "@/lib/cms/content";
import { builtinContent } from "@/lib/cms/defaults";
import { eventById } from "@/lib/ticketing/db";
import { currentUser } from "@/lib/ticketing/http";
import { paymentsReady } from "@/lib/ticketing/paystack";
import { emailReady } from "@/lib/ticketing/email";
import { bookingOpen } from "@/lib/ticketing/types";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
    const content = builtinContent(await getPublished(), "edition:2027");
    return { title: `${content.title} — Tickets`, description: content.intro };
}

export default async function Festival2027() {
    const [published, found] = await Promise.all([
        getPublished(),
        eventById("cavic-2027").catch(() => undefined),
    ]);
    // Until Cavic 2027 is published, only signed-in organisers see its passes and prices.
    const visible = found && (found.status === "published" || (await currentUser().catch(() => undefined)));
    const event = visible ? found : null;
    return (
        <EditionContent
            content={builtinContent(published, "edition:2027")}
            ticketing={{
                event,
                ready: paymentsReady(),
                deliveryReady: emailReady(),
                open: Boolean(event?.status === "published" && paymentsReady() && bookingOpen(event)),
            }}
        />
    );
}
