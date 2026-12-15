import { ticketingPreview } from "@/lib/ticketing/preview";
import { createClient, type InStatement, type Transaction } from "@libsql/client";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { HttpError } from "@/lib/ticketing/http";

const schema = [
    "CREATE TABLE IF NOT EXISTS cms_sessions (token TEXT PRIMARY KEY, method TEXT NOT NULL, email TEXT, expires INTEGER NOT NULL)",
    "CREATE INDEX IF NOT EXISTS cms_sessions_expiry ON cms_sessions(expires)",
    "CREATE TABLE IF NOT EXISTS cms_rate (source TEXT NOT NULL, window INTEGER NOT NULL, attempts INTEGER NOT NULL, PRIMARY KEY(source, window))",
    "CREATE TABLE IF NOT EXISTS cms_documents (id TEXT PRIMARY KEY, revision TEXT NOT NULL, body TEXT NOT NULL)",
    "CREATE TABLE IF NOT EXISTS cms_history (id TEXT NOT NULL, version TEXT NOT NULL, body TEXT NOT NULL, created TEXT NOT NULL, PRIMARY KEY(id, version))",
    "CREATE INDEX IF NOT EXISTS cms_history_by_date ON cms_history(id, created DESC)",
    "CREATE TABLE IF NOT EXISTS cms_redirects (id TEXT PRIMARY KEY, target TEXT NOT NULL)",
    "CREATE TABLE IF NOT EXISTS cms_assets (file TEXT PRIMARY KEY, uploaded TEXT NOT NULL)",
    "CREATE TABLE IF NOT EXISTS cms_public_assets (file TEXT NOT NULL, id TEXT NOT NULL, PRIMARY KEY(file, id))",
    "CREATE INDEX IF NOT EXISTS cms_public_assets_document ON cms_public_assets(id)",
    "CREATE TABLE IF NOT EXISTS cms_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)",
];

let ready: ReturnType<typeof initialize> | undefined;
let writes: Promise<unknown> = Promise.resolve();

async function initialize() {
    if (ticketingPreview) throw new HttpError("CMS editing is disabled in the ticketing preview.", 503);
    const url = process.env.CMS_DATABASE_URL || (process.env.VERCEL ? process.env.TURSO_DATABASE_URL : undefined);
    if (process.env.VERCEL && (!url || url.startsWith("file:"))) {
        throw new HttpError("Connect a hosted CMS database.", 503);
    }
    const local = resolve(process.cwd(), "data/cms/studio.sqlite");
    if (!url) mkdirSync(dirname(local), { recursive: true, mode: 0o700 });
    const client = createClient({
        url: url || `file:${local}`,
        authToken: process.env.CMS_DATABASE_AUTH_TOKEN || process.env.TURSO_AUTH_TOKEN,
    });
    try {
        await client.batch(schema, "write");
        return client;
    } catch (error) {
        client.close();
        throw error;
    }
}

export function cmsDatabase() {
    return ready ??= initialize().catch(error => { ready = undefined; throw error; });
}

export async function cmsQuery(statement: InStatement) {
    return (await cmsDatabase()).execute(statement);
}

export function cmsWrite<T>(update: (transaction: Transaction) => Promise<T>): Promise<T> {
    const result = writes.then(async () => {
        const transaction = await (await cmsDatabase()).transaction("write");
        try {
            const value = await update(transaction);
            await transaction.commit();
            return value;
        } catch (error) {
            if (!transaction.closed) await transaction.rollback().catch(() => undefined);
            throw error;
        } finally {
            transaction.close();
        }
    });
    writes = result.catch(() => undefined);
    return result;
}
