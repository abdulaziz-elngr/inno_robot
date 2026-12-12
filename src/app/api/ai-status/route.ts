import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
/** Vercel: allow the provider call (10 s timeout below) to finish. */
export const maxDuration = 25;

type Result =
  | { state: "ok"; latencyMs: number; model: string; provider: string; checkedAt: string }
  | { state: "error" | "unconfigured"; message: string; status?: number; model?: string; provider?: string; checkedAt: string };

/** Short-lived cache so the public endpoint can't be used to burn provider tokens. */
let cache: { at: number; result: Result } | null = null;
const CACHE_MS = 8_000;
const TIMEOUT_MS = 20_000;

function providerName(baseUrl: string): string {
  try {
    const host = new URL(baseUrl).hostname;
    if (host.includes("googleapis.com")) return "Google Gemini";
    if (host.includes("openai.com")) return "OpenAI";
    if (host.includes("openrouter")) return "OpenRouter";
    if (host.includes("groq")) return "Groq";
    if (host.includes("azure")) return "Azure OpenAI";
    return host;
  } catch {
    return "custom";
  }
}

async function callProvider(baseUrl: string, apiKey: string, model: string, tokenField: "max_tokens" | "max_completion_tokens", signal: AbortSignal) {
  return fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
    body: JSON.stringify({ model, ...(process.env.AI_REASONING_EFFORT?.trim() ? { reasoning_effort: process.env.AI_REASONING_EFFORT.trim() } : {}), messages: [{ role: "user", content: "ping" }], [tokenField]: 5 }),
    signal,
    cache: "no-store",
  });
}

async function upstreamMessage(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { error?: { message?: string } | string };
    const raw = typeof body.error === "string" ? body.error : body.error?.message;
    return (raw ?? "").slice(0, 200);
  } catch {
    return "";
  }
}

/** GET /api/ai-status — makes one tiny real request to the AI provider and reports whether it worked. */
export async function GET() {
  if (cache && Date.now() - cache.at < CACHE_MS) return NextResponse.json(cache.result, { headers: { "cache-control": "no-store" } });

  const apiKey = process.env.AI_API_KEY?.trim();
  const model = process.env.AI_MODEL?.trim() || "";
  const baseUrl = (process.env.AI_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, "");
  const provider = providerName(baseUrl);
  const checkedAt = new Date().toISOString();

  let result: Result;
  if (!apiKey || !model) {
    result = { state: "unconfigured", message: !apiKey ? "مفتاح AI_API_KEY مش مضبوط في ملف البيئة (.env)." : "اسم الموديل AI_MODEL مش مضبوط في ملف البيئة (.env).", model, provider, checkedAt };
  } else {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    const started = Date.now();
    try {
      let res = await callProvider(baseUrl, apiKey, model, "max_tokens", controller.signal);
      let detail = "";
      if (res.status === 400) {
        detail = await upstreamMessage(res);
        // Newer models reject max_tokens; retry once with the newer field name.
        if (detail.includes("max_completion_tokens")) {
          res = await callProvider(baseUrl, apiKey, model, "max_completion_tokens", controller.signal);
          detail = res.ok ? "" : await upstreamMessage(res);
        }
      } else if (!res.ok) {
        detail = await upstreamMessage(res);
      }

      if (res.ok) {
        result = { state: "ok", latencyMs: Date.now() - started, model, provider, checkedAt };
      } else {
        const hint =
          res.status === 401 ? "المفتاح مرفوض (غلط أو منتهي)." : res.status === 404 ? "الموديل أو الرابط غير موجود." : res.status === 429 ? "الرصيد خلص أو عدد الطلبات زاد عن الحد." : "المزوّد رجّع خطأ.";
        result = { state: "error", status: res.status, message: detail ? `${hint} (${detail})` : hint, model, provider, checkedAt };
      }
    } catch (error) {
      const aborted = error instanceof Error && error.name === "AbortError";
      result = { state: "error", message: aborted ? "انتهت المهلة، المزوّد مردّش." : "تعذّر الوصول للمزوّد (مشكلة شبكة أو الرابط AI_BASE_URL غلط).", model, provider, checkedAt };
    } finally {
      clearTimeout(timer);
    }
  }

  cache = { at: Date.now(), result };
  return NextResponse.json(result, { headers: { "cache-control": "no-store" } });
}
