import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-auth";
import { describeImage } from "@/lib/gemini";
import { dropKnowledgeCache } from "@/lib/knowledge";
import { saveImage } from "@/lib/store";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const ALLOWED = new Set(["image/jpeg", "image/png", "image/webp"]);

/** POST /api/admin/images — multipart { file, name }. The browser already shrinks the picture. */
export async function POST(req: Request) {
  if (!isAdmin(req)) return NextResponse.json({ error: "غير مصرّح." }, { status: 401 });
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  const name = String(form?.get("name") ?? "").trim().slice(0, 200);
  if (!(file instanceof File) || !name) return NextResponse.json({ error: "طلب غير صالح." }, { status: 400 });
  if (!ALLOWED.has(file.type)) return NextResponse.json({ error: "نوع الصورة مش مدعوم (jpg / png / webp)." }, { status: 415 });

  const bytes = Buffer.from(await file.arrayBuffer());
  const id = crypto.createHash("sha1").update(bytes).digest("hex").slice(0, 12);
  let caption = "";
  let keywords: string[] = [];
  let warning: string | undefined;
  try {
    ({ caption, keywords } = await describeImage(bytes, file.type, name));
  } catch (e) {
    console.error(e);
    warning = "اتحفظت الصورة بس معرفتش أوصفها تلقائياً. اكتب الوصف بإيدك.";
  }
  try {
    await saveImage({ id, name, caption: caption || name, keywords, mime: file.type, base64: bytes.toString("base64") });
    dropKnowledgeCache();
    return NextResponse.json({ ok: true, id, warning });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "فشل الحفظ في قاعدة البيانات." }, { status: 500 });
  }
}
