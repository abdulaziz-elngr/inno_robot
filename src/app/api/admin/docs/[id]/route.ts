import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-auth";
import { dropKnowledgeCache } from "@/lib/knowledge";
import { deleteDoc } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!isAdmin(req)) return NextResponse.json({ error: "غير مصرّح." }, { status: 401 });
  const id = Number((await params).id);
  if (!Number.isInteger(id)) return NextResponse.json({ error: "id غلط." }, { status: 400 });
  try {
    await deleteDoc(id);
    dropKnowledgeCache();
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "فشل الحذف." }, { status: 500 });
  }
}
