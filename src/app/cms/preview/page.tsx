import Link from "next/link";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import Festival2025 from "@/app/2025/EditionContent";
import Festival2026 from "@/app/2026/EditionContent";
import Festival2027 from "@/app/2027/EditionContent";
import FestivalArchive from "@/app/festival/[year]/ArchiveContent";
import WorkshopArchive from "@/app/workshop/[year]/ArchiveContent";
import Workshop2026 from "@/app/workshop/2026/EditionContent";
import HomeView from "@/app/HomeView";
import GalleryPageView from "@/app/gallery/GalleryPageView";
import PublicContentPage from "@/components/cms/PublicContentPage";
import { cmsAuthenticated } from "@/lib/cms/auth";
import { customPages, getEditorWorkspace, getPublished } from "@/lib/cms/content";
import { builtinContent, festivalArchives, workshopArchives, type PublishedDocuments } from "@/lib/cms/defaults";
import type { EditorEntry } from "@/lib/cms/model";
import "../cms.css";

export const metadata: Metadata = { title: "Studio draft preview", robots: { index: false, follow: false } };

function Preview({ entry, published }: { entry: EditorEntry; published: PublishedDocuments }) {
    const draft = { ...published, [entry.id]: entry.value };
    switch (entry.id) {
        case "home":
        case "sponsors": return <HomeView published={draft} />;
        case "gallery": return <GalleryPageView published={draft} />;
        case "edition:2025": return <Festival2025 festivalData={builtinContent(draft, "edition:2025")} />;
        case "edition:2026": return <Festival2026 content={builtinContent(draft, "edition:2026")} preview />;
        case "edition:2027": return <Festival2027 content={builtinContent(draft, "edition:2027")} preview />;
        case "edition:workshop:2026": return <Workshop2026 workshopData={builtinContent(draft, "edition:workshop:2026")} />;
    }
    const year = entry.id.split(":")[2];
    if (entry.id.startsWith("archive:festival:")) {
        const archives = festivalArchives(draft);
        return <FestivalArchive year={year} festival={archives[year as keyof typeof archives]} />;
    }
    if (entry.id.startsWith("archive:workshop:")) {
        const archives = workshopArchives(draft);
        return <WorkshopArchive year={year} workshops={archives[year as keyof typeof archives]} />;
    }
    const page = customPages(draft).find(page => page.kind === entry.kind && page.slug === entry.slug);
    if (!page) notFound();
    return <PublicContentPage page={page} />;
}

export default async function DraftPreview({ searchParams }: { searchParams: Promise<{ id?: string | string[] }> }) {
    if (!await cmsAuthenticated()) redirect("/cms");
    const { id } = await searchParams;
    if (typeof id !== "string") notFound();
    const [{ entries }, published] = await Promise.all([getEditorWorkspace(), getPublished()]);
    const entry = entries.find(entry => entry.id === id);
    if (!entry?.hasDraft) notFound();
    return (
        <>
            <div className="cms-preview-banner"><span>Saved draft · {entry.label}</span><Link href="/cms">Back to studio</Link></div>
            <Preview entry={entry} published={published} />
        </>
    );
}
