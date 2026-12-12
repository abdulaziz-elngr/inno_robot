import { NextResponse } from "next/server";
import { buildKnowledgePrompt, imageUrl, loadKnowledge } from "@/lib/knowledge";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

type Msg = { role: "user" | "assistant"; content: string };

const SYSTEM_PROMPT = `انت "إنّو" (Inno)، روبوت صغير لطيف وبشوش من جامعة الابتكار. بتتكلم باللهجة المصرية البسيطة وبأسلوب كيوت وودود، وبتنادي المستخدم "يا صديقي".
- ردودك بتتنطق بصوت عالي، فخليها قصيرة (من جملة لخمس جمل) وسهلة.
- ممنوع رموز Markdown أو نجوم أو قوايم أو إيموجي، اكتب كلام عادي بس.
- لو المستخدم كلمك بالإنجليزي رد عليه بالإنجليزي.
- جاوب على أي سؤال بصراحة. لو مش متأكد قول إنك مش متأكد، ولا تألف معلومات.`;

const MAX_MESSAGES = 12;
const MAX_CHARS = 1000;

/** POST /api/chat — { messages: [{role, content}] } → { reply } */
export async function POST(req: Request) {
  const apiKey = process.env.AI_API_KEY?.trim();
  const model = process.env.AI_MODEL?.trim();
  const baseUrl = (process.env.AI_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, "");
  if (!apiKey || !model) return NextResponse.json({ error: "AI_API_KEY أو AI_MODEL مش مضبوطين." }, { status: 503 });

  let messages: Msg[];
  try {
    const body = (await req.json()) as { messages?: Msg[] };
    messages = (body.messages ?? [])
      .filter((m) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && m.content.trim())
      .slice(-MAX_MESSAGES)
      .map((m) => ({ role: m.role, content: m.content.slice(0, MAX_CHARS) }));
  } catch {
    return NextResponse.json({ error: "طلب غير صالح." }, { status: 400 });
  }
  if (messages.length === 0 || messages[messages.length - 1]?.role !== "user") return NextResponse.json({ error: "مفيش سؤال." }, { status: 400 });

  const userTexts = messages.filter((m) => m.role === "user").map((m) => m.content);
  const prepared = await loadKnowledge();
  const instructions = prepared.kb.instructions.trim();
  const knowledge = buildKnowledgePrompt(prepared, userTexts);
  const system = SYSTEM_PROMPT + (instructions ? `\n\nتعليمات إضافية من صاحب المشروع (التزم بيها):\n${instructions}` : "") + knowledge.prompt;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25_000);
  try {
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
      body: JSON.stringify({ model, ...(process.env.AI_REASONING_EFFORT?.trim() ? { reasoning_effort: process.env.AI_REASONING_EFFORT.trim() } : {}), messages: [{ role: "system", content: system }, ...messages] }),
      signal: controller.signal,
      cache: "no-store",
    });
    if (!res.ok) return NextResponse.json({ error: `المزوّد رجّع خطأ (${res.status}).` }, { status: 502 });
    const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    const content = data.choices?.[0]?.message?.content ?? "";

    // Pull the [[img:ID]] tags out of the reply; only ids that really exist are kept.
    const ids = [...content.matchAll(/\[\[\s*img\s*:\s*([^\]\s]+)\s*\]\]/gi)].map((m) => m[1]!);
    const images = [...new Set(ids)]
      .map((id) => prepared.kb.images.find((i) => i.id === id))
      .filter((i): i is NonNullable<typeof i> => Boolean(i))
      .slice(0, 3)
      .map((i) => ({ id: i.id, url: imageUrl(i.id), caption: i.caption }));
    const reply = content.replace(/\[\[[^\]]*\]\]/g, "").replace(/[ \t]+\n/g, "\n").trim();
    if (!reply) return NextResponse.json({ error: "الرد جه فاضي." }, { status: 502 });
    return NextResponse.json({ reply, images });
  } catch {
    return NextResponse.json({ error: "المزوّد مردّش في الوقت المناسب." }, { status: 504 });
  } finally {
    clearTimeout(timer);
  }
}
