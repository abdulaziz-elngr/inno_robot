import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const MAX_CHARS = 600;

/** Wraps raw 16-bit mono PCM in a WAV header so the browser can play it with <audio>. */
function pcmToWav(pcm: Buffer, sampleRate: number): Buffer {
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}


/** Style notes are separated from the transcript so the model performs them instead of reading them out loud. */
function buildPrompt(text: string): string {
  return `# AUDIO PROFILE: Inno
A cute, sweet, cheerful little robot who speaks Egyptian Arabic.

### DIRECTOR'S NOTES
Style: playful, warm, smiling, high-pitched, friendly. Natural Egyptian Arabic accent.
Pacing: lively but clear.
Important: perform only the transcript. Never read these notes aloud. Stop speaking when the transcript ends and add no extra sounds.

#### TRANSCRIPT
${text}`;
}

/** TTS models sometimes keep generating garbled audio after the text ends: cap the length by the text size and fade out. */
function trimTail(pcm: Buffer, sampleRate: number, chars: number): Buffer {
  const maxSeconds = chars * 0.16 + 1.5; // normal Arabic speech is ~0.07 s per character, so this is a generous ceiling
  let bytes = Math.min(pcm.length, Math.floor(maxSeconds * sampleRate) * 2);
  bytes -= bytes % 2;
  const out = Buffer.from(pcm.subarray(0, bytes));
  const fade = Math.min(Math.floor(sampleRate * 0.12), out.length / 2); // 120 ms fade-out, avoids a click at the cut
  for (let i = 0; i < fade; i++) {
    const at = out.length - (fade - i) * 2;
    out.writeInt16LE(Math.round(out.readInt16LE(at) * (1 - i / fade)), at);
  }
  return out;
}

/** POST /api/tts — { text } → audio/wav, spoken with a Gemini voice (server-side key, never sent to the browser). */
export async function POST(req: Request) {
  const apiKey = process.env.AI_API_KEY?.trim();
  if (!apiKey) return NextResponse.json({ error: "AI_API_KEY مش مضبوط." }, { status: 503 });

  const model = process.env.GEMINI_TTS_MODEL?.trim() || "gemini-2.5-flash-preview-tts";
  const voice = process.env.GEMINI_TTS_VOICE?.trim() || "Leda";
  // AI_BASE_URL looks like https://generativelanguage.googleapis.com/v1beta/openai → native API is one level up.
  const nativeBase = (process.env.AI_BASE_URL || "https://generativelanguage.googleapis.com/v1beta/openai").replace(/\/+$/, "").replace(/\/openai$/, "");

  let text = "";
  try {
    text = String(((await req.json()) as { text?: string }).text ?? "").trim().slice(0, MAX_CHARS);
  } catch {
    /* handled below */
  }
  if (!text) return NextResponse.json({ error: "مفيش نص." }, { status: 400 });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25_000);
  try {
    const res = await fetch(`${nativeBase}/models/${model}:generateContent`, {
      method: "POST",
      headers: { "x-goog-api-key": apiKey, "content-type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: buildPrompt(text) }] }],
        generationConfig: {
          responseModalities: ["AUDIO"],
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } },
        },
      }),
      signal: controller.signal,
      cache: "no-store",
    });
    if (!res.ok) return NextResponse.json({ error: `TTS رجّع خطأ (${res.status}).` }, { status: 502 });

    const data = (await res.json()) as { candidates?: { content?: { parts?: { inlineData?: { data?: string; mimeType?: string } }[] } }[] };
    const inline = data.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data)?.inlineData;
    if (!inline?.data) return NextResponse.json({ error: "مرجعش صوت." }, { status: 502 });

    const rate = Number(/rate=(\d+)/.exec(inline.mimeType ?? "")?.[1]) || 24_000;
    const wav = pcmToWav(trimTail(Buffer.from(inline.data, "base64"), rate, text.length), rate);
    return new Response(new Uint8Array(wav), { headers: { "content-type": "audio/wav", "cache-control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "خدمة الصوت مردّتش." }, { status: 504 });
  } finally {
    clearTimeout(timer);
  }
}
