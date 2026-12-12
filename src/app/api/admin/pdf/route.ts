import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-auth";
import { chunkText } from "@/lib/chunk";
import { transcribePdf } from "@/lib/gemini";
import { dropKnowledgeCache } from "@/lib/knowledge";
import { saveDoc } from "@/lib/store";

export const dynamic = "force-dynamic";
/** Reading a PDF with Gemini can take a while. */
export const maxDuration = 60;

/** POST /api/admin/pdf — multipart { file }. Vercel caps request bodies at ~4.5MB. */
export async function POST(req: Request) {
  if (!isAdmin(req)) return NextResponse.json({ error: "غير مصرّح." }, { status: 401 });
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "مفيش ملف." }, { status: 400 });
  try {
    const text = await transcribePdf(Buffer.from(await file.arrayBuffer()));
    const chunks = chunkText(text);
    if (chunks.length === 0) return NextResponse.json({ error: "معرفتش أقرا نص من الـ PDF." }, { status: 422 });
    await saveDoc(file.name.slice(0, 200), "pdf", chunks);
    dropKnowledgeCache();
    return NextResponse.json({ ok: true, chunks: chunks.length });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: e instanceof Error ? e.message : "فشلت قراءة الـ PDF." }, { status: 500 });
  }
}
