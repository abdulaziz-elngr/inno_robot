import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-auth";
import { dbConfigured, listForAdmin } from "@/lib/store";

export const dynamic = "force-dynamic";

/** GET /api/admin/kb — everything the dashboard shows. */
export async function GET(req: Request) {
  if (!isAdmin(req)) return NextResponse.json({ error: "غير مصرّح." }, { status: 401 });
  if (!dbConfigured()) return NextResponse.json({ error: "DATABASE_URL مش مضبوط، الداشبورد محتاج قاعدة بيانات." }, { status: 503 });
  try {
    return NextResponse.json({ ...(await listForAdmin()), aiConfigured: Boolean(process.env.AI_API_KEY?.trim() && process.env.AI_MODEL?.trim()) });
  } catch (e) {
    console.error(e);
    return NextResponse.json({ error: "مقدرتش أوصل لقاعدة البيانات." }, { status: 500 });
  }
}
