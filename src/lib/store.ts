import { neon } from "@neondatabase/serverless";

/** Postgres (Neon) storage for the robot's knowledge: text documents, images, and the instructions text. */

type Sql = (strings: TemplateStringsArray, ...values: unknown[]) => Promise<Record<string, unknown>[]>;

export type DocRow = { id: number; name: string; kind: string; chars: number; chunks: number; createdAt: string };
export type ImageRow = { id: string; name: string; caption: string; keywords: string[]; createdAt: string };

declare global {
  // Test hook: lets a test harness plug in another Postgres client.
  var __KB_SQL__: Sql | undefined;
}

export function dbConfigured(): boolean {
  return Boolean(globalThis.__KB_SQL__ || process.env.DATABASE_URL?.trim());
}

let cached: Sql | null = null;
function sql(): Sql {
  if (globalThis.__KB_SQL__) return globalThis.__KB_SQL__;
  if (!cached) {
    const url = process.env.DATABASE_URL?.trim();
    if (!url) throw new Error("DATABASE_URL مش مضبوط.");
    cached = neon(url) as unknown as Sql;
  }
  return cached;
}

let schema: Promise<void> | null = null;
function ensureSchema(): Promise<void> {
  if (!schema) {
    const q = sql();
    schema = (async () => {
      await q`CREATE TABLE IF NOT EXISTS kb_docs (
        id SERIAL PRIMARY KEY, name TEXT UNIQUE NOT NULL, kind TEXT NOT NULL,
        chunks JSONB NOT NULL, chars INTEGER NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      await q`CREATE TABLE IF NOT EXISTS kb_images (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, caption TEXT NOT NULL, keywords JSONB NOT NULL DEFAULT '[]'::jsonb,
        mime TEXT NOT NULL, data TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
      await q`CREATE TABLE IF NOT EXISTS kb_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`;
    })().catch((e) => {
      schema = null; // retry on the next request
      throw e;
    });
  }
  return schema;
}

const iso = (v: unknown) => new Date(v as string | number | Date).toISOString();
const asArray = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : typeof v === "string" ? (JSON.parse(v) as string[]) : []);

/* ── what the chat needs (no image bytes) ── */
export async function readKnowledge() {
  await ensureSchema();
  const q = sql();
  const [docs, images, settings] = await Promise.all([
    q`SELECT name, chunks FROM kb_docs ORDER BY id`,
    q`SELECT id, name, caption, keywords FROM kb_images ORDER BY created_at`,
    q`SELECT value FROM kb_settings WHERE key = 'instructions'`,
  ]);
  return {
    instructions: String(settings[0]?.value ?? ""),
    docs: docs.map((d) => ({ name: String(d.name), chunks: asArray(d.chunks) })),
    images: images.map((i) => ({ id: String(i.id), name: String(i.name), caption: String(i.caption), keywords: asArray(i.keywords) })),
  };
}

/* ── dashboard ── */
export async function listForAdmin() {
  await ensureSchema();
  const q = sql();
  const [docs, images, settings] = await Promise.all([
    q`SELECT id, name, kind, chars, jsonb_array_length(chunks) AS chunk_count, created_at FROM kb_docs ORDER BY id DESC`,
    q`SELECT id, name, caption, keywords, created_at FROM kb_images ORDER BY created_at DESC`,
    q`SELECT value FROM kb_settings WHERE key = 'instructions'`,
  ]);
  return {
    instructions: String(settings[0]?.value ?? ""),
    docs: docs.map((d): DocRow => ({ id: Number(d.id), name: String(d.name), kind: String(d.kind), chars: Number(d.chars), chunks: Number(d.chunk_count), createdAt: iso(d.created_at) })),
    images: images.map((i): ImageRow => ({ id: String(i.id), name: String(i.name), caption: String(i.caption), keywords: asArray(i.keywords), createdAt: iso(i.created_at) })),
  };
}

export async function saveInstructions(text: string) {
  await ensureSchema();
  await sql()`INSERT INTO kb_settings (key, value) VALUES ('instructions', ${text})
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
}

export async function saveDoc(name: string, kind: string, chunks: string[]) {
  await ensureSchema();
  const chars = chunks.reduce((n, c) => n + c.length, 0);
  await sql()`INSERT INTO kb_docs (name, kind, chunks, chars) VALUES (${name}, ${kind}, ${JSON.stringify(chunks)}::jsonb, ${chars})
    ON CONFLICT (name) DO UPDATE SET kind = EXCLUDED.kind, chunks = EXCLUDED.chunks, chars = EXCLUDED.chars, created_at = now()`;
}

export async function deleteDoc(id: number) {
  await ensureSchema();
  await sql()`DELETE FROM kb_docs WHERE id = ${id}`;
}

export async function saveImage(img: { id: string; name: string; caption: string; keywords: string[]; mime: string; base64: string }) {
  await ensureSchema();
  await sql()`INSERT INTO kb_images (id, name, caption, keywords, mime, data)
    VALUES (${img.id}, ${img.name}, ${img.caption}, ${JSON.stringify(img.keywords)}::jsonb, ${img.mime}, ${img.base64})
    ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, caption = EXCLUDED.caption, keywords = EXCLUDED.keywords`;
}

export async function updateImage(id: string, patch: { name?: string; caption?: string; keywords?: string[] }) {
  await ensureSchema();
  const q = sql();
  if (patch.name !== undefined) await q`UPDATE kb_images SET name = ${patch.name} WHERE id = ${id}`;
  if (patch.caption !== undefined) await q`UPDATE kb_images SET caption = ${patch.caption} WHERE id = ${id}`;
  if (patch.keywords !== undefined) await q`UPDATE kb_images SET keywords = ${JSON.stringify(patch.keywords)}::jsonb WHERE id = ${id}`;
}

export async function deleteImage(id: string) {
  await ensureSchema();
  await sql()`DELETE FROM kb_images WHERE id = ${id}`;
}

export async function readImage(id: string): Promise<{ mime: string; bytes: Buffer } | null> {
  await ensureSchema();
  const rows = await sql()`SELECT mime, data FROM kb_images WHERE id = ${id}`;
  const row = rows[0];
  return row ? { mime: String(row.mime), bytes: Buffer.from(String(row.data), "base64") } : null;
}
