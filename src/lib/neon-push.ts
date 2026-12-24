import { PrismaClient } from "@prisma/client";
import { db } from "@/lib/db";

// Local-only tables: migrations history and this machine's login sessions.
const SKIP = new Set(["_prisma_migrations", "Session"]);
const q = (name: string) => `"${name.replace(/"/g, '""')}"`;

/**
 * Adds local rows to Neon and updates rows that are newer locally. It never deletes,
 * and never touches the online_exam schema (that data is written online).
 */
export async function pushToNeon(url: string) {
  const neon = new PrismaClient({ datasourceUrl: url });
  try {
    const columnSql = `SELECT table_name AS t, column_name AS c FROM information_schema.columns WHERE table_schema = 'public'`;
    type Col = { t: string; c: string };
    const [local, remote] = await Promise.all([db.$queryRawUnsafe<Col[]>(columnSql), neon.$queryRawUnsafe<Col[]>(columnSql)]);
    const remoteCols = new Set(remote.map((r) => `${r.t}.${r.c}`));
    const tables = new Map<string, string[]>();
    for (const { t, c } of local) if (remoteCols.has(`${t}.${c}`) && !SKIP.has(t)) tables.set(t, [...(tables.get(t) ?? []), c]);
    for (const [t, cols] of tables) if (!cols.includes("id")) tables.delete(t);

    // Parents before children, so foreign keys are satisfied.
    const links = await db.$queryRawUnsafe<{ child: string; parent: string }[]>(
      `SELECT c.relname AS child, p.relname AS parent FROM pg_constraint f
       JOIN pg_class c ON c.oid = f.conrelid JOIN pg_class p ON p.oid = f.confrelid
       WHERE f.contype = 'f' AND f.connamespace = 'public'::regnamespace`
    );
    const order: string[] = [];
    const seen = new Set<string>();
    const visit = (t: string) => {
      if (seen.has(t)) return;
      seen.add(t);
      links.filter((l) => l.child === t).forEach((l) => visit(l.parent));
      if (tables.has(t)) order.push(t);
    };
    [...tables.keys()].forEach(visit);

    let written = 0;
    const failed: Record<string, number> = {};
    for (const t of order) {
      const cols = tables.get(t)!;
      const list = cols.map(q).join(", ");
      const set = cols.filter((c) => c !== "id").map((c) => `${q(c)} = EXCLUDED.${q(c)}`).join(", ");
      // Rows without updatedAt cannot be compared, so existing ones are left as they are.
      const conflict = cols.includes("updatedAt")
        ? `ON CONFLICT (id) DO UPDATE SET ${set} WHERE target."updatedAt" < EXCLUDED."updatedAt"`
        : "ON CONFLICT DO NOTHING";
      const insert = `INSERT INTO public.${q(t)} AS target (${list})
        SELECT ${list} FROM json_populate_recordset(NULL::public.${q(t)}, $1::json) ${conflict}`;

      for (let offset = 0; ; offset += 500) {
        const [{ rows, n } = { rows: null, n: 0 }] = await db.$queryRawUnsafe<{ rows: string | null; n: number }[]>(
          `SELECT json_agg(x)::text AS rows, count(*)::int AS n FROM (SELECT * FROM public.${q(t)} ORDER BY id LIMIT 500 OFFSET ${offset}) x`
        );
        if (!rows) break;
        try {
          written += await neon.$executeRawUnsafe(insert, rows);
        } catch {
          // One conflicting row must not block the rest of the batch.
          for (const row of JSON.parse(rows) as unknown[]) {
            try {
              written += await neon.$executeRawUnsafe(insert, JSON.stringify([row]));
            } catch (err) {
              failed[t] = (failed[t] ?? 0) + 1;
              console.error("[neon-push]", t, (err as Error).message);
            }
          }
        }
        if (n < 500) break;
      }
    }
    return { written, failed };
  } finally {
    await neon.$disconnect();
  }
}

/** Copies only the online_exam tables from Neon to this server. Neon wins; nothing is deleted. */
export async function pullOnlineExams(url: string) {
  const neon = new PrismaClient({ datasourceUrl: url });
  try {
    let written = 0;
    const failed: Record<string, number> = {};
    for (const t of ["exams", "questions", "results"]) {
      const cols = (
        await db.$queryRawUnsafe<{ c: string }[]>(
          `SELECT column_name AS c FROM information_schema.columns WHERE table_schema = 'online_exam' AND table_name = '${t}'`
        )
      ).map((r) => r.c);
      if (!cols.length) throw new Error("online_exam is missing locally: run SYNC-NEON once.");
      const list = cols.map(q).join(", ");
      const set = cols.filter((c) => c !== "id").map((c) => `${q(c)} = EXCLUDED.${q(c)}`).join(", ");
      const insert = `INSERT INTO online_exam.${q(t)} (${list}) OVERRIDING SYSTEM VALUE
        SELECT ${list} FROM json_populate_recordset(NULL::online_exam.${q(t)}, $1::json)
        ON CONFLICT (id) DO UPDATE SET ${set}`;
      const rows = await neon.$queryRawUnsafe<{ row: string }[]>(`SELECT row_to_json(x)::text AS row FROM online_exam.${q(t)} x`);
      for (const { row } of rows) {
        try {
          written += await db.$executeRawUnsafe(insert, `[${row}]`);
        } catch (err) {
          failed[t] = (failed[t] ?? 0) + 1;
          console.error("[neon-pull]", t, (err as Error).message);
        }
      }
    }
    return { written, failed };
  } finally {
    await neon.$disconnect();
  }
}
