"use client";

import { useState } from "react";
import { Icon } from "@/components/Icon";
import { apiPost, useApi } from "@/lib/client";

/** mode "settings" edits the Neon link; mode "push" is the dashboard button. Hidden without permission. */
export function NeonSync({ mode, onDone }: { mode: "settings" | "push" | "pull"; onDone?: () => void }) {
  const [url, setUrl] = useState("");
  const [saved, setSaved] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const { data } = useApi<{ available: boolean; masked: string }>("/api/neon-sync", [saved]);
  if (!data?.available) return null;

  async function run(action: "save" | "push" | "pull") {
    if (action === "push" && !window.confirm("هيتبعت الجديد والمتعدل من اللاب لـ Neon. تكمل؟")) return;
    setBusy(true);
    setMessage("");
    try {
      const res = await apiPost<{ written?: number; failed?: Record<string, number> }>("/api/neon-sync", { action, url });
      if (action === "save") {
        setUrl("");
        setSaved((n) => n + 1);
        setMessage("اتحفظ ✓");
      } else {
        const failed = Object.entries(res.failed ?? {}).map(([t, n]) => `${t}: ${n}`).join("، ");
        setMessage(`${action === "pull" ? "اتنزل" : "اتبعت"} ${res.written} سجل.${failed ? ` فيه سجلات فشلت — ${failed}` : " ✓"}`);
        onDone?.();
      }
    } catch (err) {
      setMessage((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const pull = mode === "pull";
  const button = (
    <button disabled={busy || (mode === "settings" && !url)} onClick={() => run(mode === "settings" ? "save" : mode)} className="btn-primary w-full gap-2 sm:w-auto">
      {busy ? <Icon name="spinner" className="h-5 w-5 animate-spin" /> : mode !== "settings" && <Icon name={pull ? "cloudDown" : "cloudUp"} className="h-5 w-5" />}
      {busy ? "جاري التنفيذ… متقفلش الصفحة" : mode === "settings" ? "حفظ اللينك" : pull ? "تنزيل الامتحانات" : "رفع البيانات"}
    </button>
  );

  return (
    <div className="card my-4 space-y-3 p-4" dir="rtl">
      {mode === "settings" ? (
        <>
          <p className="font-bold">لينك قاعدة Neon</p>
          {data.masked && <p className="break-all text-xs opacity-60" dir="ltr">{data.masked}</p>}
          <input type="password" dir="ltr" className="input" placeholder="postgresql://..." value={url} onChange={(e) => setUrl(e.target.value)} />
          {button}
        </>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-bold">{pull ? "نتايج الامتحانات من Neon" : "مزامنة بيانات اللاب"}</p>
            <p className="text-sm opacity-60">{pull ? "نزّل أحدث النتايج على السيستم" : "ارفع الجديد والمتعدل على Neon"}</p>
          </div>
          {button}
        </div>
      )}
      {message && <p className="text-sm" role="status">{message}</p>}
    </div>
  );
}
