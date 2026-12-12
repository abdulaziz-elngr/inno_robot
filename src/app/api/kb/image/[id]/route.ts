import { NextResponse } from "next/server";
import { readImage } from "@/lib/store";

export const dynamic = "force-dynamic";

/** GET /api/kb/image/:id — public; the id is a hash of the content, so it can be cached forever. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = (await params).id;
  if (!/^[0-9a-f]{12}$/.test(id)) return NextResponse.json({ error: "not found" }, { status: 404 });
  try {
    const img = await readImage(id);
    if (!img) return NextResponse.json({ error: "not found" }, { status: 404 });
    return new Response(new Uint8Array(img.bytes), { headers: { "content-type": img.mime, "cache-control": "public, max-age=31536000, immutable" } });
  } catch {
    return NextResponse.json({ error: "unavailable" }, { status: 503 });
  }
}
