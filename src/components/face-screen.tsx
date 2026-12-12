"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Bluetooth, BluetoothConnected, BluetoothOff, LayoutDashboard, Mic, PhoneOff, Sparkles } from "lucide-react";
import { cn } from "@/lib/cn";
import { RobotFace } from "@/components/robot/face";
import { ImagePanel } from "@/components/robot/image-panel";
import { ThemeToggle } from "@/components/theme-toggle";
import { useRobotFace } from "@/components/robot/use-face";
import { useConversation } from "@/components/robot/use-conversation";
import { useRobotBluetooth } from "@/lib/bluetooth";

type AiResult =
  | { state: "ok"; latencyMs: number; model: string; provider: string }
  | { state: "error" | "unconfigured"; message: string; model?: string; provider?: string };

type AiView = { state: "checking" } | AiResult;

/** The whole app: the robot's face, a Bluetooth connect button, and an AI API health check. */
export function FaceScreen() {
  const face = useRobotFace();
  const [ai, setAi] = useState<AiView>({ state: "checking" });
  const checking = useRef(false);
  const convo = useConversation(face.emit);
  const inConversation = convo.status !== "idle";
  const hasImages = inConversation && convo.images.length > 0;

  const bt = useRobotBluetooth({
    onConnected: () => face.emit({ type: "GREET" }),
    onLost: () => face.emit({ type: "WARNING", message: "bluetooth-lost" }),
    onFailed: () => face.emit({ type: "WARNING", message: "bluetooth-failed" }),
  });

  const checkAi = useCallback(async () => {
    if (checking.current) return;
    checking.current = true;
    setAi({ state: "checking" });
    face.emit({ type: "THINK_START" });
    try {
      const res = await fetch("/api/ai-status", { cache: "no-store" });
      const data = (await res.json()) as AiResult;
      setAi(data);
      if (data.state === "ok") face.emit({ type: "COMMAND_COMPLETED" });
      else if (data.state === "unconfigured") face.emit({ type: "WARNING" });
      else face.emit({ type: "COMMAND_FAILED" });
    } catch {
      setAi({ state: "error", message: "السيرفر نفسه مردّش." });
      face.emit({ type: "COMMAND_FAILED" });
    } finally {
      checking.current = false;
    }
  }, [face]);

  useEffect(() => {
    void checkAi();
    // Run once on load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ── Bluetooth row ── */
  const btConnected = bt.status === "connected";
  const btBusy = bt.status === "connecting";
  const btText =
    bt.status === "unsupported"
      ? "المتصفح ده مش بيدعم البلوتوث. استخدم Chrome على أندرويد أو الكمبيوتر."
      : btConnected
        ? `متصل بـ ${bt.deviceName}`
        : btBusy
          ? "جاري الاتصال…"
          : (bt.error ?? "غير متصل");
  const BtIcon = btConnected ? BluetoothConnected : bt.status === "unsupported" ? BluetoothOff : Bluetooth;

  /* ── AI row ── */
  const aiTone = ai.state === "ok" ? "bg-success" : ai.state === "checking" ? "bg-warning" : ai.state === "unconfigured" ? "bg-warning" : "bg-error";
  const aiText =
    ai.state === "checking"
      ? "جاري الفحص…"
      : ai.state === "ok"
        ? `شغّالة · ${ai.latencyMs}ms · ${ai.model}`
        : ai.state === "unconfigured"
          ? `غير مضبوطة: ${ai.message}`
          : `مش شغّالة: ${ai.message}`;

  const notes: string[] = [];
  if (bt.status === "unsupported") notes.push(btText);
  else if (bt.error && !btConnected) notes.push(`البلوتوث: ${bt.error}`);
  if (ai.state === "error" || ai.state === "unconfigured") notes.push(`الذكاء الاصطناعي: ${ai.message}`);

  return (
    <div className="fixed inset-0 overflow-y-auto bg-bg">
      <div className="mx-auto flex min-h-full w-full max-w-5xl flex-col px-4 py-4">
        {/* Header: university logo + theme switch */}
        <header className="flex items-center justify-between gap-4">
          <div className="flex items-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo-light.png" alt="Innovation University" width={716} height={193} className="h-10 w-auto dark:hidden sm:h-12" />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo-dark.png" alt="Innovation University" width={716} height={193} className="hidden h-10 w-auto dark:block sm:h-12" />
          </div>
          <div className="flex items-center gap-2">
            {inConversation && (
              <button
                type="button"
                onClick={convo.end}
                disabled={convo.status === "farewell"}
                className="flex h-10 items-center gap-2 rounded-xl bg-error px-4 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                <PhoneOff className="size-4" aria-hidden />
                إنهاء المحادثة
              </button>
            )}
            {/* Dashboard */}
            <Link
              href="/admin"
              aria-label="لوحة التحكم"
              title="لوحة التحكم"
              className="flex size-10 items-center justify-center rounded-xl border border-border bg-card/80 text-muted backdrop-blur transition-colors hover:text-fg"
            >
              <LayoutDashboard className="size-5" aria-hidden />
            </Link>

            {/* Bluetooth */}
            <button
              type="button"
              onClick={btConnected ? bt.disconnect : bt.connect}
              disabled={btBusy || bt.status === "checking" || bt.status === "unsupported"}
              aria-label={btConnected ? "افصل البلوتوث" : "اتصل بالروبوت"}
              title={`${btConnected ? "اضغط للفصل · " : "اضغط للاتصال · "}${btText}`}
              className={cn(
                "relative flex size-10 items-center justify-center rounded-xl border border-border bg-card/80 backdrop-blur transition-colors hover:text-fg disabled:opacity-50",
                btConnected ? "text-success" : "text-muted",
              )}
            >
              <BtIcon className="size-5" aria-hidden />
              {(btConnected || btBusy) && (
                <span className={cn("absolute -end-0.5 -top-0.5 size-3 rounded-full border-2 border-card", btConnected ? "bg-success" : "animate-pulse bg-warning")} aria-hidden />
              )}
            </button>

            {/* AI status (click to re-check) */}
            <button
              type="button"
              onClick={() => void checkAi()}
              disabled={ai.state === "checking"}
              aria-label="فحص الذكاء الاصطناعي"
              title={`${aiText} · اضغط للفحص تاني`}
              className="relative flex size-10 items-center justify-center rounded-xl border border-border bg-card/80 text-muted backdrop-blur transition-colors hover:text-fg disabled:opacity-70"
            >
              <Sparkles className={cn("size-5", ai.state === "checking" && "animate-pulse")} aria-hidden />
              <span className={cn("absolute -end-0.5 -top-0.5 size-3 rounded-full border-2 border-card", aiTone, ai.state === "checking" && "animate-pulse")} aria-hidden />
            </button>

            <ThemeToggle />
          </div>
        </header>

        {/* Short notes, only when something needs attention (the icons above hold the details in their tooltips) */}
        {notes.length > 0 && (
          <div className="mt-2 flex flex-col items-center gap-0.5 text-center" aria-live="polite">
            {notes.map((n) => (
              <p key={n} className="text-xs text-error">
                {n}
              </p>
            ))}
          </div>
        )}

        <main className="my-auto flex flex-col items-center gap-5 py-4">
          <div className={cn("flex w-full items-center justify-center gap-4", hasImages && "flex-col md:flex-row")}>
            <div className={cn("block", hasImages ? "w-[min(62vw,calc(28dvh*1.63))] shrink-0 md:w-[min(44vw,calc(46dvh*1.63))]" : "w-[min(92vw,calc(46dvh*1.63))]")}>
              <RobotFace state={face.state} size={1256} className="h-auto w-full" />
            </div>
            {hasImages && <ImagePanel images={convo.images} onClose={convo.clearImages} className="w-[min(88vw,420px)] md:w-[min(40vw,460px)]" />}
          </div>

          {/* Conversation */}
          <div className="flex w-full max-w-3xl flex-col items-center gap-2" aria-live="polite">
            {!inConversation ? (
              <button
                type="button"
                onClick={() => void convo.start()}
                disabled={!convo.supported}
                className="flex h-12 items-center gap-2 rounded-2xl bg-primary px-8 text-base font-semibold text-white transition-colors hover:bg-primary-deep disabled:opacity-50"
              >
                <Mic className="size-5" aria-hidden />
                ابدأ محادثة
              </button>
            ) : (
              <p className="text-sm font-semibold text-fg">
                {convo.status === "greeting" || convo.status === "speaking"
                  ? "إنّو بيتكلم…"
                  : convo.status === "listening"
                    ? "بسمعك… اتكلم"
                    : convo.status === "thinking"
                      ? "بفكّر…"
                      : "مع السلامة يا صديقي 👋"}
              </p>
            )}
            {convo.heard && convo.status !== "farewell" && <p className="max-w-full text-center text-sm text-muted">{convo.heard}</p>}
            {convo.reply && (convo.status === "speaking" || convo.status === "listening") && <p className="max-w-xl rounded-2xl border border-border bg-card/80 px-4 py-2 text-center text-sm text-fg">{convo.reply}</p>}
            {!convo.supported && <p className="text-xs text-muted">المتصفح ده مش بيدعم الكلام والاستماع. استخدم Chrome أو Edge.</p>}
            {convo.error && <p className="text-xs text-error">{convo.error}</p>}
          </div>
        </main>
      </div>
    </div>
  );
}
