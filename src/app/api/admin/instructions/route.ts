import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-auth";
import { dropKnowledgeCache } from "@/lib/knowledge";
import { saveInstructions } from "@/lib/store";

export const dynamic = "force-dynamic";

/** PUT /api/admin/instructions — { text } */
export async function PUT(req: Request) {
  if (!isAdmin(req)) return NextResponse.json({ error: "غير مصرّح." }, { status: 401 });
  const { text } = (await req.json().catch(() => ({}))) as { text?: string };
  if (typeof text !== "string") return NextResponse.json({ error: "طلب غير صالح." }, { status: 400 });
  try {
    await saveInstructions(text.slice(0, 8000));
    dropKnowledgeCache();
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "فشل الحفظ." }, { status: 500 });
  }
}
