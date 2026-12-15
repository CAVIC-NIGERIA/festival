import { ticketingPreview } from "@/lib/ticketing/preview";
import { del, get, list, put, BlobPreconditionFailedError } from "@vercel/blob";
import type { Transaction } from "@libsql/client";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { HttpError } from "@/lib/ticketing/http";
import { cmsDatabase, cmsQuery, cmsWrite } from "./database";
import { assetFile, assetFiles, imagePaths, mediaFilename } from "./media-path";
import imageIndex from "@/app/data/cms-image-paths.json";
import type { CmsDocument, ContentValue } from "./model";
import { vercelSnapshotName } from "./vercel-overview";

type Documents = Record<string, CmsDocument>;
type Published = { documents: Record<string, ContentValue>; redirects: Record<string, string>; generation: number };
const prefix = "festival-cms/v1";
const localDir = path.join(process.cwd(), "data", "cms");
const backupName = "published.json";
const bundledImages = new Set(imageIndex);
let migration: Promise<unknown> | undefined;
let localBackups: Promise<unknown> = Promise.resolve();

function blobToken() {
    return process.env.CMS_BLOB_READ_WRITE_TOKEN || (process.env.VERCEL ? process.env.BLOB_READ_WRITE_TOKEN : undefined);
}

export function storageMode() {
    if (ticketingPreview) return "disabled";
    if (process.env.NODE_ENV !== "development" && blobToken()) return "blob";
    if (!process.env.VERCEL && (process.env.NODE_ENV === "development" || process.env.CMS_LOCAL_STORAGE === "1")) return "local";
    return "disabled";
}

function missing(error: unknown) {
    return (error as NodeJS.ErrnoException).code === "ENOENT";
}

async function readJson<T>(name: string): Promise<{ value: T; etag?: string } | undefined> {
    if (storageMode() === "blob") {
        const result = await get(`${prefix}/${name}`, { access: "private", token: blobToken(), useCache: false });
        if (!result) return;
        if (result.statusCode !== 200) throw new Error("Unexpected CMS storage response.");
        return { value: await new Response(result.stream).json(), etag: result.blob.etag };
    }
    try {
        return { value: JSON.parse(readFileSync(path.join(localDir, name), "utf8")) };
    } catch (error) {
        if (!missing(error)) throw error;
    }
}

export async function readVercelSnapshot() {
    if (storageMode() === "disabled") return;
    return (await readJson<unknown>(vercelSnapshotName))?.value;
}

async function indexPublished(transaction: Transaction, id: string, published?: ContentValue) {
    await transaction.execute({ sql: "DELETE FROM cms_public_assets WHERE id=?", args: [id] });
    if (published === undefined) return;
    const files = assetFiles(published);
    if (files.length) await transaction.batch(files.map(file => ({
        sql: "INSERT INTO cms_public_assets VALUES (?,?)", args: [file, id],
    })));
}

async function legacyAssets() {
    const directory = `${prefix}/images/`;
    if (storageMode() === "blob") {
        const assets = [];
        let cursor: string | undefined;
        do {
            const page = await list({ prefix: directory, cursor, token: blobToken() });
            for (const blob of page.blobs) {
                const file = blob.pathname.slice(directory.length);
                if (mediaFilename.test(file)) assets.push({ file, uploaded: blob.uploadedAt.toISOString() });
            }
            cursor = page.hasMore ? page.cursor : undefined;
        } while (cursor);
        return assets;
    }
    try {
        const directory = path.join(localDir, "images");
        const files = await readdir(directory, { withFileTypes: true });
        return await Promise.all(files.filter(entry => entry.isFile() && mediaFilename.test(entry.name)).map(async ({ name }) => ({
            file: name, uploaded: (await stat(path.join(directory, name))).mtime.toISOString(),
        })));
    } catch (error) {
        if (!missing(error)) throw error;
        return [];
    }
}

async function migrate() {
    if (storageMode() === "disabled") return;
    if ((await cmsQuery("SELECT key FROM cms_meta WHERE key='migrated'")).rows.length) return;
    const [legacy, assets] = await Promise.all([
        readJson<{ documents: Documents }>("content.json"),
        legacyAssets(),
    ]);
    await cmsWrite(async transaction => {
        if ((await transaction.execute("SELECT key FROM cms_meta WHERE key='migrated'")).rows.length) return;
        if (assets.length) await transaction.batch(assets.map(asset => ({
            sql: "INSERT OR IGNORE INTO cms_assets VALUES (?,?)", args: [asset.file, asset.uploaded],
        })));
        for (const [id, document] of Object.entries(legacy?.value.documents ?? {})) {
            await transaction.execute({ sql: "INSERT OR IGNORE INTO cms_documents VALUES (?,?,?)", args: [id, randomUUID(), JSON.stringify(document)] });
            for (const file of new Set([...assetFiles(document.draft), ...assetFiles(document.published ?? null)])) {
                await transaction.execute({ sql: "INSERT OR IGNORE INTO cms_assets VALUES (?,?)", args: [file, document.draftAt] });
            }
            await indexPublished(transaction, id, document.published);
        }
        await transaction.execute("INSERT INTO cms_meta VALUES ('migrated','1')");
        await transaction.execute("INSERT OR IGNORE INTO cms_meta VALUES ('generation','0')");
    });
}

export function ensureDocuments() {
    return migration ??= migrate().catch(error => { migration = undefined; throw error; });
}

export async function readSnapshot() {
    if (storageMode() === "disabled") return { documents: {} as Documents, revisions: {} as Record<string, string> };
    await ensureDocuments();
    const { rows } = await cmsQuery("SELECT id, revision, body FROM cms_documents");
    return {
        documents: Object.fromEntries(rows.map(row => [String(row.id), JSON.parse(String(row.body)) as CmsDocument])),
        revisions: Object.fromEntries(rows.map(row => [String(row.id), String(row.revision)])),
    };
}

export async function readDocument(id: string) {
    await ensureDocuments();
    const row = (await cmsQuery({ sql: "SELECT revision, body FROM cms_documents WHERE id=?", args: [id] })).rows[0];
    if (row) return { revision: String(row.revision), document: JSON.parse(String(row.body)) as CmsDocument };
}

export async function readPublication(): Promise<Published> {
    if (storageMode() === "disabled") return { documents: {}, redirects: {}, generation: 0 };
    await ensureDocuments();
    const [content, aliases, version] = await (await cmsDatabase()).batch([
        "SELECT id, body FROM cms_documents WHERE json_type(body,'$.published') IS NOT NULL",
        "SELECT id, target FROM cms_redirects",
        "SELECT value FROM cms_meta WHERE key='generation'",
    ], "read");
    return {
        documents: Object.fromEntries(content.rows.map(row => [String(row.id), (JSON.parse(String(row.body)) as CmsDocument).published!])),
        redirects: Object.fromEntries(aliases.rows.map(row => [String(row.id), String(row.target)])),
        generation: Number(version.rows[0]?.value ?? 0),
    };
}

export async function publicationBackup() {
    const backup = await readJson<Published>(backupName);
    if (backup) return backup.value;
    const legacy = await readJson<{ documents: Documents }>("content.json");
    if (!legacy) return;
    const documents = Object.fromEntries(Object.entries(legacy.value.documents).flatMap(([id, document]) =>
        document.published === undefined ? [] : [[id, document.published]]));
    return { documents, redirects: {}, generation: 0 };
}

export function refreshPublicationBackup() {
    const refresh = async () => {
        for (let attempt = 0; attempt < 3; attempt++) {
            const last = await readJson<Published>(backupName);
            const current = await readPublication();
            if (last && last.value.generation >= current.generation) return;
            const body = JSON.stringify(current);
            if (storageMode() === "blob") {
                try {
                    await put(`${prefix}/${backupName}`, body, {
                        access: "private", token: blobToken(), contentType: "application/json",
                        allowOverwrite: !!last?.etag, ifMatch: last?.etag,
                    });
                    return;
                } catch (error) {
                    if (!(error instanceof BlobPreconditionFailedError) && (last || !await readJson<Published>(backupName))) throw error;
                }
            } else {
                const temporary = path.join(localDir, `published-${randomUUID()}.tmp`);
                try {
                    await writeFile(temporary, body, { mode: 0o600 });
                    await rename(temporary, path.join(localDir, backupName));
                } finally {
                    await rm(temporary, { force: true });
                }
                return;
            }
        }
        throw new Error("Could not refresh the published content backup.");
    };
    const result = localBackups.then(refresh);
    localBackups = result.catch(() => undefined);
    return result;
}

export async function publishGeneration(transaction: Transaction) {
    await transaction.execute("UPDATE cms_meta SET value=CAST(value AS INTEGER)+1 WHERE key='generation'");
}

export class CmsConflict extends HttpError {
    constructor(public latest: { document: CmsDocument; revision: string } | null) {
        super("This page changed in another editor. Review the current version before saving again.", 409);
    }
}

async function currentDocument(transaction: Transaction, id: string, revision: string) {
    const row = (await transaction.execute({ sql: "SELECT revision,body FROM cms_documents WHERE id=?", args: [id] })).rows[0];
    const latest = row ? { revision: String(row.revision), document: JSON.parse(String(row.body)) as CmsDocument } : null;
    if ((latest?.revision ?? "") !== revision) throw new CmsConflict(latest);
    return latest?.document;
}

export async function readHistory(id: string) {
    await ensureDocuments();
    const { rows } = await cmsQuery({ sql: "SELECT version,body,created FROM cms_history WHERE id=? ORDER BY created DESC, rowid DESC LIMIT 30", args: [id] });
    return rows.map(row => ({ version: String(row.version), value: JSON.parse(String(row.body)) as ContentValue, saved: String(row.created) }));
}

export async function writeDocument(id: string, revision: string, update: (current?: CmsDocument) => CmsDocument, publishing = false) {
    if (storageMode() === "disabled") throw new HttpError("Connect the studio storage first.", 503);
    await ensureDocuments();
    return cmsWrite(async transaction => {
        const current = await currentDocument(transaction, id, revision);
        if (!current && (await transaction.execute({ sql: "SELECT id FROM cms_redirects WHERE id=?", args: [id] })).rows.length) {
            throw new HttpError("This address is reserved by an existing page redirect.", 409);
        }
        const document = update(current);
        if (publishing && document.published !== undefined) {
            await validateImages(document.published, transaction);
        }
        for (const file of assetFiles(document.draft)) {
            if (!(await transaction.execute({ sql: "SELECT file FROM cms_assets WHERE file=?", args: [file] })).rows.length) {
                throw new HttpError("An uploaded image was removed. Choose a replacement image.", 400);
            }
        }
        const nextRevision = randomUUID();
        await transaction.execute({
            sql: "INSERT INTO cms_documents VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET revision=excluded.revision, body=excluded.body",
            args: [id, nextRevision, JSON.stringify(document)],
        });
        if (publishing) {
            if (current?.published !== undefined) {
                await transaction.execute({
                    sql: "INSERT INTO cms_history VALUES (?,?,?,?)",
                    args: [id, randomUUID(), JSON.stringify(current.published), current.publishedAt ?? new Date().toISOString()],
                });
                await transaction.execute({
                    sql: "DELETE FROM cms_history WHERE id=? AND rowid NOT IN (SELECT rowid FROM cms_history WHERE id=? ORDER BY created DESC,rowid DESC LIMIT 30)",
                    args: [id, id],
                });
            }
            await indexPublished(transaction, id, document.published);
            await publishGeneration(transaction);
        }
        return { document, revision: nextRevision };
    });
}

export async function changeAddress(id: string, revision: string, target?: string) {
    if (storageMode() === "disabled") throw new HttpError("Connect the studio storage first.", 503);
    await ensureDocuments();
    return cmsWrite(async transaction => {
        const current = await currentDocument(transaction, id, revision);
        if (!current) throw new HttpError("Save the draft first.", 404);
        if (!target && current.published !== undefined) throw new HttpError("Unpublish this page before deleting it.", 409);
        const nextRevision = randomUUID();
        if (target) {
            const occupied = await transaction.execute({
                sql: "SELECT id FROM cms_documents WHERE id=? UNION ALL SELECT id FROM cms_redirects WHERE id=?", args: [target, target],
            });
            if (occupied.rows.length) throw new HttpError("That address is already in use.", 409);
            await transaction.batch([
                { sql: "UPDATE cms_documents SET id=?, revision=? WHERE id=?", args: [target, nextRevision, id] },
                { sql: "UPDATE cms_history SET id=? WHERE id=?", args: [target, id] },
                { sql: "UPDATE cms_redirects SET target=? WHERE target=?", args: [target, id] },
                { sql: "INSERT INTO cms_redirects VALUES (?,?)", args: [id, target] },
            ]);
            await indexPublished(transaction, id);
            await indexPublished(transaction, target, current.published);
        } else {
            await transaction.batch([
                { sql: "DELETE FROM cms_documents WHERE id=?", args: [id] },
                { sql: "DELETE FROM cms_history WHERE id=?", args: [id] },
                { sql: "DELETE FROM cms_redirects WHERE target=?", args: [id] },
            ]);
        }
        await publishGeneration(transaction);
        return { document: current, revision: nextRevision };
    });
}

async function validateImages(value: ContentValue, transaction: Transaction) {
    for (const source of new Set(imagePaths(value))) {
        const file = assetFile(source);
        if (file) {
            if ((await transaction.execute({ sql: "SELECT file FROM cms_assets WHERE file=?", args: [file] })).rows.length) continue;
        } else if (bundledImages.has(source)) {
            continue;
        } else if (process.env.NODE_ENV === "development" && /^\/(?:[\w.-]+\/)*[\w.-]+\.(?:png|jpe?g|webp|gif|avif|svg)$/i.test(source) &&
            !source.split("/").some(segment => segment === ".." || segment === ".")) {
            const asset = await stat(path.join(process.cwd(), "public", source)).catch(() => undefined);
            if (asset?.isFile()) continue;
        }
        throw new HttpError(`Image not found: ${source}. Upload or choose an existing image.`);
    }
}

export async function saveImage(buffer: Buffer) {
    if (storageMode() === "disabled") throw new HttpError("Connect a private Vercel Blob store to upload images.", 503);
    await ensureDocuments();
    const file = `${randomUUID()}.webp`;
    if (storageMode() === "blob") {
        await put(`${prefix}/images/${file}`, buffer, { access: "private", token: blobToken(), contentType: "image/webp" });
    } else {
        const directory = path.join(localDir, "images");
        await mkdir(directory, { recursive: true, mode: 0o700 });
        await writeFile(path.join(directory, file), buffer, { flag: "wx", mode: 0o600 });
    }
    await cmsQuery({ sql: "INSERT INTO cms_assets VALUES (?,?)", args: [file, new Date().toISOString()] });
    return `/media/cms/${file}`;
}

export async function readImage(file: string): Promise<BodyInit | null> {
    if (!mediaFilename.test(file)) return null;
    if (storageMode() === "blob") {
        const result = await get(`${prefix}/images/${file}`, { access: "private", token: blobToken() });
        return result?.statusCode === 200 ? result.stream : null;
    }
    if (storageMode() === "local") {
        try {
            return new Uint8Array(await readFile(path.join(localDir, "images", file)));
        } catch (error) {
            if (!missing(error)) throw error;
        }
    }
    return null;
}

export async function imageIsPublished(file: string) {
    if (!mediaFilename.test(file) || storageMode() === "disabled") return false;
    await ensureDocuments();
    return Boolean((await cmsQuery({ sql: "SELECT 1 FROM cms_public_assets WHERE file=? LIMIT 1", args: [file] })).rows.length);
}

export async function listAssets() {
    await ensureDocuments();
    return (await cmsQuery("SELECT file, uploaded FROM cms_assets ORDER BY uploaded DESC, file")).rows.map(row => ({
        path: `/media/cms/${row.file}`, uploaded: String(row.uploaded),
    }));
}

export async function deleteAsset(url: string) {
    const file = assetFile(url);
    if (!file) throw new HttpError("Choose an uploaded image.");
    await ensureDocuments();
    await cmsWrite(async transaction => {
        const results = await transaction.batch(["SELECT body FROM cms_documents", "SELECT body FROM cms_history"]);
        const [documents, history] = results;
        const referenced = documents.rows.some(row => {
            const doc = JSON.parse(String(row.body)) as CmsDocument;
            return assetFiles(doc.draft).includes(file) || assetFiles(doc.published ?? null).includes(file);
        }) || history.rows.some(row => assetFiles(JSON.parse(String(row.body))).includes(file));
        if (referenced) throw new HttpError("This image is used in a draft, live page, or saved version.", 409);
        if (!(await transaction.execute({ sql: "SELECT file FROM cms_assets WHERE file=?", args: [file] })).rows.length) {
            throw new HttpError("This image is already gone.", 404);
        }
        if (storageMode() === "blob") await del(`${prefix}/images/${file}`, { token: blobToken() });
        else await rm(path.join(localDir, "images", file), { force: true });
        await transaction.execute({ sql: "DELETE FROM cms_assets WHERE file=?", args: [file] });
    });
}
