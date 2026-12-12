/** Server-side helpers that call Gemini's native API (reads PDFs, describes images). Uses the same AI_* env vars as the chat. */

function config() {
  const apiKey = process.env.AI_API_KEY?.trim();
  const model = process.env.AI_MODEL?.trim();
  const baseUrl = (process.env.AI_BASE_URL || "https://generativelanguage.googleapis.com/v1beta/openai").replace(/\/+$/, "");
  if (!apiKey || !model) throw new Error("AI_API_KEY أو AI_MODEL مش مضبوطين.");
  return { apiKey, model, nativeBase: baseUrl.replace(/\/openai$/, "") };
}

type Part = { text: string } | { inlineData: { mimeType: string; data: string } };

async function gemini(parts: Part[], generationConfig: Record<string, unknown> = {}): Promise<string> {
  const { apiKey, model, nativeBase } = config();
  for (let attempt = 1; attempt <= 3; attempt++) {
    const res = await fetch(`${nativeBase}/models/${model}:generateContent`, {
      method: "POST",
      headers: { "x-goog-api-key": apiKey, "content-type": "application/json" },
      body: JSON.stringify({ contents: [{ parts }], generationConfig: { temperature: 0.1, ...generationConfig } }),
      cache: "no-store",
    });
    if (res.ok) {
      const data = (await res.json()) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
      return (data.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? "").join("").trim();
    }
    if ((res.status === 429 || res.status >= 500) && attempt < 3) {
      await new Promise((r) => setTimeout(r, 1500 * attempt));
      continue;
    }
    throw new Error(`Gemini رجّع خطأ ${res.status}.`);
  }
  return "";
}

export async function transcribePdf(bytes: Buffer): Promise<string> {
  const prompt =
    "حوّل محتوى الـ PDF ده كله لنص نظيف ومرتب بنفس لغته الأصلية (عربي / إنجليزي). حافظ على العناوين والقوايم، وحوّل الجداول لنص مفهوم. لو فيه صور أو رسومات مهمة اوصفها في جملة بين أقواس. ماتضيفش أي شرح أو تعليق من عندك.";
  return gemini([{ text: prompt }, { inlineData: { mimeType: "application/pdf", data: bytes.toString("base64") } }], { temperature: 0 });
}

export async function describeImage(bytes: Buffer, mimeType: string, fileName: string): Promise<{ caption: string; keywords: string[] }> {
  const prompt = `دي صورة هتتعرض في موقع روبوت تعريفي لجامعة الابتكار. اسم الملف: "${fileName}".
رجّع JSON بس بالشكل ده:
{"caption": "وصف مختصر بالعربي (جملة أو جملتين) لما في الصورة. لو فيها مبنى أو كلية أو مكان أو شخص قول اسمه بس لو واضح من اسم الملف أو من كتابة ظاهرة في الصورة، وماتألفش أسماء.",
 "keywords": ["6 إلى 12 كلمة مفتاحية بالعربي والإنجليزي بيسأل بيها الناس عن الصورة دي"]}`;
  const text = await gemini([{ text: prompt }, { inlineData: { mimeType, data: bytes.toString("base64") } }], { responseMimeType: "application/json" });
  try {
    const j = JSON.parse(text.replace(/^```json|```$/g, "").trim()) as { caption?: unknown; keywords?: unknown };
    return {
      caption: String(j.caption ?? "").trim(),
      keywords: Array.isArray(j.keywords) ? j.keywords.map(String).slice(0, 15) : [],
    };
  } catch {
    return { caption: "", keywords: [] };
  }
}
