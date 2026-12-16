import home from "@/app/data/home.json";
import festivals from "@/app/data/festivals.json";
import workshops from "@/app/data/workshops.json";
import festival2025 from "@/app/data/2025.json";
import festival2026 from "@/app/data/2026.json";
import festival2027 from "@/app/data/2027.json";
import workshop2026 from "@/app/data/2026-workshop.json";
import { fieldKind, isImage, isLink, listItemSamples, type ContentValue, type EditorEntry } from "./model";

const { sponsors, gallery, ...homeContent } = home;

export const defaults = {
    home: {
        ...homeContent,
        heroTitle: "Welcome to Cavic Festival 2027",
        heroSubtitle: "Realms Reimagined. New Perspectives. New Possibilities.",
        heroImage: "/2027-festival-flyer.jpg",
        eventDate: "2027-11-04T09:00:00.000Z",
        heroImageAlt: "Cavic Festival 2027 — Realms Reimagined: New Perspectives. New Possibilities.",
        heroNotice: "Save the date",
        heroButton: "Cavic 2027",
        heroLink: "/2027",
        workshopImage: "/images/cavic/wsp-Q3bmGzyW.jpg",
        workshopImageAlt: "Workshop preview",
        workshopLink: "/workshop/2024",
        callToAction: { ...home.callToAction, buttonLink: "/contact" },
    },
    sponsors,
    gallery,
    "archive:festival:2023": festivals["2023"],
    "archive:festival:2024": festivals["2024"],
    "archive:festival:2025": festivals["2025"],
    "archive:workshop:2023": workshops["2023"],
    "archive:workshop:2024": workshops["2024"],
    "archive:workshop:2025": workshops["2025"],
    "archive:workshop:2026": workshops["2026"],
    "edition:2025": festival2025,
    "edition:2026": festival2026,
    "edition:2027": festival2027,
    "edition:workshop:2026": workshop2026,
};

export type BuiltinId = keyof typeof defaults;
export type PublishedDocuments = Record<string, ContentValue>;

const siteEntries = [
    ["home", "Home page", "/"],
    ["sponsors", "Sponsors & partners", "/#partners"],
    ["gallery", "Gallery photos", "/gallery"],
] as const;
const editionEntries = [
    ["edition:2027", "2027 promotion", "/2027"],
    ["edition:2026", "2026 promotion", "/2026"],
    ["edition:2025", "2025 promotion", "/2025"],
    ["edition:workshop:2026", "2026 workshop", "/workshop/2026"],
    ["archive:festival:2025", "2025 festival", "/festival/2025"],
    ["archive:festival:2024", "2024 festival", "/festival/2024"],
    ["archive:festival:2023", "2023 festival", "/festival/2023"],
    ["archive:workshop:2025", "2025 workshops", "/workshop/2025"],
    ["archive:workshop:2024", "2024 workshops", "/workshop/2024"],
    ["archive:workshop:2023", "2023 workshops", "/workshop/2023"],
] as const;

export const builtinEntries = [
    ...siteEntries.map(([id, label, href]) => ({ id, label, href, group: "Site" as const })),
    ...editionEntries.map(([id, label, href]) => ({ id, label, href, group: "Current and archived editions" as const })),
] satisfies Pick<EditorEntry, "id" | "label" | "href" | "group">[];

export function isBuiltin(id: string): id is BuiltinId {
    return Object.hasOwn(defaults, id);
}

const retiredImages = new Set([
    "/exhibitions/connected-home.jpg",
    "/exhibitions/future-work.jpg",
    "/speakers/mike-chen.jpg",
    "/gallery/tech-workshop-2024-1.jpg",
    "/gallery/tech-workshop-2024-2.jpg",
]);

export function mergeDefaults(template: ContentValue, stored?: ContentValue, key = ""): ContentValue {
    if (stored === undefined) return template;
    if (typeof stored === "string" && (fieldKind(key) === "image" || key === "images") && retiredImages.has(stored)) return "";
    if (template && stored && typeof template === "object" && typeof stored === "object" &&
        !Array.isArray(template) && !Array.isArray(stored)) {
        return { ...stored, ...Object.fromEntries(Object.entries(template).map(([field, value]) => [field, mergeDefaults(value, stored[field], field)])) };
    }
    if (Array.isArray(template) && Array.isArray(stored) && template.length) {
        return stored.map((item, index) => {
            const objects = template.filter((sample): sample is Record<string, ContentValue> => sample !== null && typeof sample === "object" && !Array.isArray(sample));
            if (!objects.length || !item || typeof item !== "object" || Array.isArray(item)) return typeof item === "string" ? mergeDefaults(item, item, key) : item;
            const sample = objects.find(entry => "id" in entry && "id" in item && entry.id === item.id) ??
                objects.find(entry => Object.keys(entry).every(key => Object.hasOwn(item, key))) ?? objects[index] ?? objects[0];
            return mergeDefaults(sample, item, key);
        });
    }
    return stored;
}

export function builtinContent<K extends BuiltinId>(published: PublishedDocuments, id: K): typeof defaults[K] {
    return mergeDefaults(builtinTemplate(id), published[id]) as typeof defaults[K];
}

export function homePageData(published: PublishedDocuments) {
    return {
        ...builtinContent(published, "home"),
        sponsors: builtinContent(published, "sponsors"),
        gallery: builtinContent(published, "gallery"),
    };
}

export function festivalArchives(published: PublishedDocuments) {
    return {
        "2023": builtinContent(published, "archive:festival:2023"),
        "2024": builtinContent(published, "archive:festival:2024"),
        "2025": builtinContent(published, "archive:festival:2025"),
    };
}

export function workshopArchives(published: PublishedDocuments) {
    return {
        "2023": builtinContent(published, "archive:workshop:2023"),
        "2024": builtinContent(published, "archive:workshop:2024"),
        "2025": builtinContent(published, "archive:workshop:2025"),
        "2026": builtinContent(published, "archive:workshop:2026"),
    };
}

export function validBuiltinContent(value: unknown, samples: ContentValue[], key: string): value is ContentValue {
    const sample = samples.find(item => typeof item === typeof value &&
        (item === null) === (value === null) && Array.isArray(item) === Array.isArray(value));
    if (sample === undefined) return false;
    if (typeof value === "string" && typeof sample === "string") {
        if (value.length > 16000) return false;
        if (!value || samples.includes(value)) return true;
        if (key === "video") return /^https:\/\/(www\.)?(youtube\.com|youtu\.be)\//.test(value);
        if (fieldKind(key) === "image") return isImage(value);
        if (fieldKind(key) === "link") return isLink(value);
        return true;
    }
    if (Array.isArray(sample)) {
        if (!Array.isArray(value) || value.length > 150) return false;
        const items = listItemSamples(key, samples.flatMap(item => Array.isArray(item) ? item : []));
        return value.every(item => items.length > 0 && validBuiltinContent(item, items, key === "images" && typeof items[0] === "string" ? "image" : key));
    }
    if (sample && typeof sample === "object" && value && typeof value === "object" && !Array.isArray(value)) {
        const objects = samples.filter((item): item is Record<string, ContentValue> => !!item && typeof item === "object" && !Array.isArray(item));
        const fields = new Set(objects.flatMap(Object.keys));
        const required = [...fields].filter(field => objects.every(item => Object.hasOwn(item, field)));
        return required.every(field => Object.hasOwn(value, field)) &&
            Object.entries(value).every(([field, item]) => fields.has(field) &&
                validBuiltinContent(item, objects.filter(object => Object.hasOwn(object, field)).map(object => object[field]), field));
    }
    if (typeof sample === "number") return typeof value === "number" && Number.isFinite(value);
    if (typeof sample === "boolean") return typeof value === "boolean";
    return sample === null && value === null;
}

export function builtinTemplate(id: BuiltinId): ContentValue {
    return defaults[id] as ContentValue;
}
