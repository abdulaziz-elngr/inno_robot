"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { FaceEvent } from "./face-machine";

/** Arabic spelling of the name reads better for the voice engine than "Inno". */
const GREETING_SPOKEN = "إزيّك يا صديقي، أنا إنّو. إزاي أقدر أساعدك؟";
const FAREWELL_SPOKEN = "مع السلامة يا صديقي.";
const SORRY_SPOKEN = "معلش يا صديقي، حصلت مشكلة صغيرة. ممكن تقولها تاني؟";
const LANG = "ar-EG";

export type ConversationStatus = "idle" | "greeting" | "listening" | "thinking" | "speaking" | "farewell";
type ChatMsg = { role: "user" | "assistant"; content: string };
export type ShownImage = { id: string; url: string; caption: string };

/* Minimal typings for the (prefixed) Web Speech recognition API. */
type SpeechResultList = { length: number; [i: number]: { 0: { transcript: string }; isFinal: boolean } };
type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: { results: SpeechResultList }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  abort: () => void;
};
type RecognitionCtor = new () => Recognition;

function getRecognitionCtor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function pickVoice(): SpeechSynthesisVoice | undefined {
  const voices = window.speechSynthesis.getVoices();
  return voices.find((v) => v.lang.toLowerCase() === "ar-eg") ?? voices.find((v) => v.lang.toLowerCase().startsWith("ar"));
}

/**
 * Hands-free voice chat: greets, then loops  listen → ask the AI (/api/chat) → speak the answer (/api/tts)
 * until `end()` is called, which says goodbye. Drives the robot face through `emit`.
 */
export function useConversation(emit: (event: FaceEvent) => void) {
  const [status, setStatus] = useState<ConversationStatus>("idle");
  const [heard, setHeard] = useState("");
  const [reply, setReply] = useState("");
  const [images, setImages] = useState<ShownImage[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [supported, setSupported] = useState(true);

  const session = useRef(0); // bumped on every start/end so stale async work is ignored
  const active = useRef(false);
  const recognition = useRef<Recognition | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  const cancelSpeech = useRef<(() => void) | null>(null);
  const abortChat = useRef<AbortController | null>(null);
  const history = useRef<ChatMsg[]>([]);
  const audioCache = useRef(new Map<string, string>()); // fixed phrases (greeting/goodbye) → blob URL
  const utterance = useRef<SpeechSynthesisUtterance | null>(null);

  useEffect(() => {
    const ok = getRecognitionCtor() !== null && "speechSynthesis" in window;
    setSupported(ok);
    if (!ok) return;
    window.speechSynthesis.getVoices();
    const warm = () => window.speechSynthesis.getVoices();
    window.speechSynthesis.addEventListener("voiceschanged", warm);
    return () => window.speechSynthesis.removeEventListener("voiceschanged", warm);
  }, []);

  const stopRecognition = useCallback(() => {
    const rec = recognition.current;
    recognition.current = null;
    if (!rec) return;
    rec.onresult = null;
    rec.onerror = null;
    rec.onend = null;
    try {
      rec.abort();
    } catch {
      /* already stopped */
    }
  }, []);

  /** Speaks with the Gemini voice; falls back to a pitched-up browser voice if the TTS API fails. Resolves when done or cancelled. */
  const speak = useCallback(async (text: string, token: number, cacheable = false): Promise<void> => {
    const stillMine = () => token === session.current;

    let url = cacheable ? audioCache.current.get(text) : undefined;
    if (!url) {
      try {
        const ctl = new AbortController();
        cancelSpeech.current = () => ctl.abort();
        const res = await fetch("/api/tts", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ text }),
          signal: ctl.signal,
        });
        if (!res.ok) throw new Error(String(res.status));
        url = URL.createObjectURL(await res.blob());
        if (cacheable) audioCache.current.set(text, url);
      } catch (e) {
        if (!(e instanceof DOMException && e.name === "AbortError")) {
          const code = e instanceof Error && /^\d+$/.test(e.message) ? ` (كود ${e.message})` : "";
          setError(`صوت جوجل مش شغال${code}. بستخدم صوت المتصفح بدله.`);
        }
        url = undefined;
      }
    }
    if (!stillMine()) return;

    await new Promise<void>((resolve) => {
      let finished = false;
      const done = () => {
        if (finished) return;
        finished = true;
        cancelSpeech.current = null;
        resolve();
      };

      if (url && audio.current) {
        const el = audio.current;
        el.src = url;
        el.onended = done;
        el.onerror = done;
        cancelSpeech.current = () => {
          el.pause();
          done();
        };
        el.play().catch(done);
        return;
      }

      // Fallback: built-in browser voice, made higher and lighter to sound cuter.
      const synth = window.speechSynthesis;
      synth.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = LANG;
      u.pitch = 1.7;
      u.rate = 1.05;
      const voice = pickVoice();
      if (voice) u.voice = voice;
      else setError("صوت جوجل مش شغال ومفيش صوت عربي متثبت على الجهاز، عشان كده مفيش صوت. راجع إعدادات الصوت (TTS).");
      u.onend = done;
      u.onerror = done;
      utterance.current = u;
      cancelSpeech.current = () => {
        synth.cancel();
        done();
      };
      synth.speak(u);
    });
  }, []);

  const listenTurn = useCallback(
    (token: number) => {
      const Ctor = getRecognitionCtor();
      if (!Ctor || token !== session.current || !active.current) return;

      setStatus("listening");
      emit({ type: "LISTEN_START" });

      const rec = new Ctor();
      rec.lang = LANG;
      rec.continuous = false; // one utterance per turn; it ends by itself when the user stops talking
      rec.interimResults = true;
      let text = "";
      rec.onresult = (e) => {
        let t = "";
        for (let i = 0; i < e.results.length; i++) t += (e.results[i]?.[0]?.transcript ?? "") + " ";
        text = t.trim();
        setHeard(text);
      };
      rec.onerror = (e) => {
        if (e.error === "not-allowed" || e.error === "service-not-allowed") {
          setError("مفيش صلاحية للميكروفون. اسمح بالميكروفون من إعدادات المتصفح وجرّب تاني.");
          active.current = false;
          session.current += 1;
          stopRecognition();
          setStatus("idle");
          emit({ type: "RESET" });
        }
        // "no-speech" / "aborted" / "network": onend below just listens again.
      };
      rec.onend = () => {
        if (token !== session.current || !active.current) return;
        recognition.current = null;
        if (text) void answer(text, token);
        else setTimeout(() => listenTurn(token), 250);
      };
      recognition.current = rec;
      try {
        rec.start();
      } catch {
        /* start() throws if already running; onend will retry */
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [emit, stopRecognition],
  );

  const answer = useCallback(
    async (userText: string, token: number) => {
      setStatus("thinking");
      emit({ type: "THINK_START" });
      history.current = [...history.current, { role: "user" as const, content: userText }].slice(-12);

      let replyText: string | null = null;
      let replyImages: ShownImage[] = [];
      try {
        const ctl = new AbortController();
        abortChat.current = ctl;
        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ messages: history.current }),
          signal: ctl.signal,
        });
        const data = (await res.json()) as { reply?: string; images?: ShownImage[]; error?: string };
        if (!res.ok || !data.reply) throw new Error(data.error ?? "chat failed");
        replyText = data.reply;
        replyImages = data.images ?? [];
      } catch {
        if (token !== session.current) return;
        setError("مقدرتش أوصل للذكاء الاصطناعي. اتأكد من الإعدادات والنت.");
      } finally {
        abortChat.current = null;
      }
      if (token !== session.current || !active.current) return;

      if (replyText) {
        setError(null);
        history.current = [...history.current, { role: "assistant" as const, content: replyText }];
        setReply(replyText);
        setImages(replyImages);
      } else {
        history.current = history.current.slice(0, -1); // drop the unanswered question
      }

      setStatus("speaking");
      emit({ type: "SPEAK_START" });
      await speak(replyText ?? SORRY_SPOKEN, token);
      if (token !== session.current || !active.current) return;
      setHeard("");
      listenTurn(token);
    },
    [emit, listenTurn, speak],
  );

  const start = useCallback(async () => {
    if (active.current) return;
    setError(null);
    setHeard("");
    setReply("");
    setImages([]);
    history.current = [];

    // Unlock audio playback inside the click, and ask for the mic before the greeting.
    audio.current = audio.current ?? new Audio();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => t.stop());
    } catch (e) {
      const name = e instanceof DOMException ? e.name : "";
      setError(
        name === "NotFoundError"
          ? "مفيش ميكروفون متوصل بالجهاز. وصّل ميكروفون واختاره في إعدادات ويندوز."
          : name === "NotReadableError"
            ? "الميكروفون مستخدم في برنامج تاني أو ويندوز حاجبه. اقفل البرامج التانية وجرّب."
            : "محتاج إذن الميكروفون عشان أسمعك. اسمح بيه من إعدادات الموقع وأعد تحميل الصفحة.",
      );
      return;
    }

    const token = ++session.current;
    active.current = true;
    setStatus("greeting");
    emit({ type: "SPEAK_START" });

    await speak(GREETING_SPOKEN, token, true);
    if (token !== session.current || !active.current) return;
    listenTurn(token);
  }, [emit, listenTurn, speak]);

  const end = useCallback(async () => {
    if (!active.current) return;
    active.current = false;
    const token = ++session.current;
    stopRecognition();
    abortChat.current?.abort();
    cancelSpeech.current?.();
    window.speechSynthesis?.cancel();
    setHeard("");
    setReply("");
    setImages([]);
    setStatus("farewell");
    emit({ type: "SPEAK_START" });

    await speak(FAREWELL_SPOKEN, token, true);
    if (token !== session.current) return;
    history.current = [];
    setStatus("idle");
    emit({ type: "SPEAK_END" });
  }, [emit, speak, stopRecognition]);

  // Leaving the page silences everything.
  useEffect(() => {
    const cache = audioCache.current;
    return () => {
      active.current = false;
      session.current += 1;
      stopRecognition();
      abortChat.current?.abort();
      cancelSpeech.current?.();
      cache.forEach((u) => URL.revokeObjectURL(u));
      if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
    };
  }, [stopRecognition]);

  const clearImages = useCallback(() => setImages([]), []);

  return { status, heard, reply, images, clearImages, error, supported, start, end };
}
