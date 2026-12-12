import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-auth";
import { dropKnowledgeCache } from "@/lib/knowledge";
import { deleteImage, updateImage } from "@/lib/store";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** PATCH — { name?, caption?, keywords? } so a wrong automatic description can be fixed by hand. */
export async function PATCH(req: Request, { params }: Ctx) {
  if (!isAdmin(req)) return NextResponse.json({ error: "غير مصرّح." }, { status: 401 });
  const id = (await params).id;
  const body = (await req.json().catch(() => ({}))) as { name?: string; caption?: string; keywords?: unknown };
  const patch: { name?: string; caption?: string; keywords?: string[] } = {};
  if (typeof body.name === "string" && body.name.trim()) patch.name = body.name.trim().slice(0, 200);
  if (typeof body.caption === "string" && body.caption.trim()) patch.caption = body.caption.trim().slice(0, 600);
  if (Array.isArray(body.keywords)) patch.keywords = body.keywords.map((k) => String(k).trim()).filter(Boolean).slice(0, 20);
  try {
    await updateImage(id, patch);
    dropKnowledgeCache();
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "فشل الحفظ." }, { status: 500 });
  }
}

export async function DELETE(req: Request, { params }: Ctx) {
  if (!isAdmin(req)) return NextResponse.json({ error: "غير مصرّح." }, { status: 401 });
  try {
    await deleteImage((await params).id);
    dropKnowledgeCache();
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "فشل الحذف." }, { status: 500 });
  }
}
