import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-auth";
import { chunkText } from "@/lib/chunk";
import { dropKnowledgeCache } from "@/lib/knowledge";
import { saveDoc } from "@/lib/store";

export const dynamic = "force-dynamic";

/** POST /api/admin/docs — { name, kind, text }: a document the browser already turned into text (pptx, docx, txt…). */
export async function POST(req: Request) {
  if (!isAdmin(req)) return NextResponse.json({ error: "غير مصرّح." }, { status: 401 });
  const { name, kind, text } = (await req.json().catch(() => ({}))) as { name?: string; kind?: string; text?: string };
  if (!name?.trim() || typeof text !== "string") return NextResponse.json({ error: "طلب غير صالح." }, { status: 400 });
  const chunks = chunkText(text.slice(0, 400_000));
  if (chunks.length === 0) return NextResponse.json({ error: "الملف مفيهوش نص أقدر أقراه." }, { status: 422 });
  try {
    await saveDoc(name.trim().slice(0, 200), (kind ?? "text").slice(0, 20), chunks);
    dropKnowledgeCache();
    return NextResponse.json({ ok: true, chunks: chunks.length });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "فشل الحفظ في قاعدة البيانات." }, { status: 500 });
  }
}
