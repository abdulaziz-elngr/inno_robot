"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { FileText, Home, ImageIcon, LoaderCircle, LogOut, Save, Trash2, Upload } from "lucide-react";
import { cn } from "@/lib/cn";
import { ThemeToggle } from "@/components/theme-toggle";
import { compressImage, readDocx, readPptx } from "@/lib/office";

type Doc = { id: number; name: string; kind: string; chars: number; chunks: number };
type Img = { id: string; name: string; caption: string; keywords: string[] };
type Data = { instructions: string; docs: Doc[]; images: Img[]; aiConfigured: boolean };
type Job = { key: number; name: string; status: "waiting" | "working" | "done" | "error"; note?: string };

const MAX_PDF_BYTES = 4_200_000; // Vercel rejects request bodies above ~4.5MB
const KIND_LABEL: Record<string, string> = { pdf: "PDF", pptx: "عرض تقديمي", docx: "Word", text: "نص" };

const stem = (name: string) => name.replace(/\.[^.]+$/, "");
const ext = (name: string) => name.split(".").pop()?.toLowerCase() ?? "";

class Unauthorized extends Error {}

async function call<T = Record<string, unknown>>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { cache: "no-store", ...init });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (res.status === 401 && path !== "/api/admin/login") throw new Unauthorized();
  if (!res.ok) throw new Error(data.error ?? `خطأ ${res.status}`);
  return data;
}

export function Dashboard() {
  const [data, setData] = useState<Data | null>(null);
  const [state, setState] = useState<"loading" | "login" | "ready" | "error">("loading");
  const [problem, setProblem] = useState("");

  const refresh = useCallback(async () => {
    try {
      setData(await call<Data>("/api/admin/kb"));
      setState("ready");
    } catch (e) {
      if (e instanceof Unauthorized) setState("login");
      else {
        setProblem(e instanceof Error ? e.message : "حصل خطأ.");
        setState("error");
      }
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (state === "loading") return <Shell><Centered><LoaderCircle className="size-6 animate-spin text-muted" aria-label="جاري التحميل" /></Centered></Shell>;
  if (state === "login") return <Shell><Login onDone={refresh} /></Shell>;
  if (state === "error" || !data) return <Shell><Centered><p className="max-w-md text-center text-sm text-error">{problem}</p></Centered></Shell>;

  return (
    <Shell
      actions={
        <button
          type="button"
          onClick={async () => {
            await call("/api/admin/logout", { method: "POST" }).catch(() => {});
            setState("login");
          }}
          className="flex h-10 items-center gap-2 rounded-xl border border-border bg-card/80 px-3 text-sm text-muted transition-colors hover:text-fg"
        >
          <LogOut className="size-4" aria-hidden /> خروج
        </button>
      }
    >
      <Panel data={data} refresh={refresh} onUnauthorized={() => setState("login")} />
    </Shell>
  );
}

function Shell({ children, actions }: { children: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="min-h-dvh bg-bg">
      <div className="mx-auto w-full max-w-4xl px-4 py-4">
        <header className="mb-6 flex items-center justify-between gap-3">
          <h1 className="text-lg font-semibold text-fg">لوحة تحكم إنّو</h1>
          <div className="flex items-center gap-2">
            {actions}
            <Link href="/" aria-label="الصفحة الرئيسية" title="الصفحة الرئيسية" className="flex size-10 items-center justify-center rounded-xl border border-border bg-card/80 text-muted transition-colors hover:text-fg">
              <Home className="size-5" aria-hidden />
            </Link>
            <ThemeToggle />
          </div>
        </header>
        {children}
      </div>
    </div>
  );
}

const Centered = ({ children }: { children: React.ReactNode }) => <div className="flex min-h-[50dvh] items-center justify-center">{children}</div>;

function Login({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      await call("/api/admin/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password }) });
      onDone();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "حصل خطأ.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Centered>
      <form onSubmit={submit} className="flex w-full max-w-sm flex-col gap-3 rounded-2xl border border-border bg-card p-5">
        <label htmlFor="pw" className="text-sm font-semibold text-fg">كلمة سر اللوحة</label>
        <input id="pw" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus autoComplete="current-password" className="h-11 rounded-xl border border-border bg-bg px-3 text-fg outline-none focus:border-ring" />
        {err && <p className="text-xs text-error">{err}</p>}
        <button type="submit" disabled={busy || !password} className="h-11 rounded-xl bg-primary text-sm font-semibold text-white transition-colors hover:bg-primary-deep disabled:opacity-50">
          {busy ? "…" : "دخول"}
        </button>
      </form>
    </Centered>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="mb-6 rounded-2xl border border-border bg-card/80 p-4">
      <h2 className="text-base font-semibold text-fg">{title}</h2>
      {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
      <div className="mt-3">{children}</div>
    </section>
  );
}

function Panel({ data, refresh, onUnauthorized }: { data: Data; refresh: () => Promise<void>; onUnauthorized: () => void }) {
  const guard = useCallback(
    async <T,>(fn: () => Promise<T>): Promise<T> => {
      try {
        return await fn();
      } catch (e) {
        if (e instanceof Unauthorized) onUnauthorized();
        throw e;
      }
    },
    [onUnauthorized],
  );

  return (
    <>
      {!data.aiConfigured && (
        <p className="mb-4 rounded-xl border border-warning/40 bg-warning/10 p-3 text-xs text-fg">AI_API_KEY أو AI_MODEL مش مضبوطين، فقراءة الـ PDF ووصف الصور التلقائي مش هيشتغلوا.</p>
      )}
      <Uploader guard={guard} refresh={refresh} />
      <Instructions initial={data.instructions} guard={guard} />
      <DocList docs={data.docs} guard={guard} refresh={refresh} />
      <ImageGrid images={data.images} guard={guard} refresh={refresh} />
    </>
  );
}

type Guard = <T>(fn: () => Promise<T>) => Promise<T>;

/* ───────────────────────────── upload ───────────────────────────── */

function Uploader({ guard, refresh }: { guard: Guard; refresh: () => Promise<void> }) {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [drag, setDrag] = useState(false);
  const busy = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const counter = useRef(0);

  const patch = (key: number, p: Partial<Job>) => setJobs((js) => js.map((j) => (j.key === key ? { ...j, ...p } : j)));

  async function uploadImage(blob: Blob, name: string): Promise<string | undefined> {
    const small = await compressImage(blob);
    const form = new FormData();
    form.set("file", new File([small], `${name}.jpg`, { type: "image/jpeg" }));
    form.set("name", name);
    const r = await guard(() => call<{ warning?: string }>("/api/admin/images", { method: "POST", body: form }));
    return r.warning;
  }

  const saveText = (name: string, kind: string, text: string) =>
    guard(() => call("/api/admin/docs", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, kind, text }) }));

  async function processFile(file: File, key: number) {
    const e = ext(file.name);
    patch(key, { status: "working" });
    try {
      if (["jpg", "jpeg", "png", "webp"].includes(e)) {
        const warning = await uploadImage(file, stem(file.name));
        patch(key, { status: "done", note: warning });
      } else if (e === "pdf") {
        if (file.size > MAX_PDF_BYTES) throw new Error("الـ PDF أكبر من 4MB. قسّمه لأجزاء أصغر.");
        const form = new FormData();
        form.set("file", file);
        await guard(() => call("/api/admin/pdf", { method: "POST", body: form }));
        patch(key, { status: "done" });
      } else if (e === "pptx") {
        const { text, images } = await readPptx(file);
        if (text) await saveText(file.name, "pptx", text);
        let failed = 0;
        for (const [i, img] of images.entries()) {
          patch(key, { note: `الصور ${i + 1} / ${images.length}` });
          try {
            await uploadImage(img.blob, `${stem(file.name)} - ${img.label}`);
          } catch (err) {
            if (err instanceof Unauthorized) throw err;
            failed++;
          }
        }
        if (!text && images.length === 0) throw new Error("مفيش نص ولا صور أقدر أقراها.");
        patch(key, { status: "done", note: `${text ? "النص" : ""}${text && images.length ? " + " : ""}${images.length ? `${images.length - failed} صورة` : ""}` });
      } else if (e === "docx") {
        const text = await readDocx(file);
        if (!text.trim()) throw new Error("الملف فاضي.");
        await saveText(file.name, "docx", text);
        patch(key, { status: "done" });
      } else if (["txt", "md", "csv"].includes(e)) {
        await saveText(file.name, "text", await file.text());
        patch(key, { status: "done" });
      } else {
        throw new Error("نوع الملف مش مدعوم.");
      }
    } catch (err) {
      patch(key, { status: "error", note: err instanceof Error ? err.message : "فشل." });
    }
  }

  async function handle(files: FileList | File[]) {
    const list = Array.from(files);
    if (list.length === 0 || busy.current) return;
    busy.current = true;
    const queued = list.map((f) => ({ key: ++counter.current, file: f }));
    setJobs(queued.map(({ key, file }) => ({ key, name: file.name, status: "waiting" })));
    for (const { key, file } of queued) await processFile(file, key);
    busy.current = false;
    await refresh();
  }

  return (
    <Section title="رفع ملفات" hint="PDF، عروض PowerPoint، Word، نصوص، وصور. ارفع أكتر من ملف مرة واحدة. الـ PDF لحد 4MB.">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          void handle(e.dataTransfer.files);
        }}
        className={cn("flex flex-col items-center gap-2 rounded-xl border-2 border-dashed p-6 text-center transition-colors", drag ? "border-primary bg-primary/5" : "border-border")}
      >
        <Upload className="size-7 text-muted" aria-hidden />
        <p className="text-sm text-fg">اسحب الملفات هنا</p>
        <button type="button" onClick={() => inputRef.current?.click()} className="h-10 rounded-xl bg-primary px-5 text-sm font-semibold text-white transition-colors hover:bg-primary-deep">
          اختار ملفات
        </button>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept=".pdf,.pptx,.docx,.txt,.md,.csv,.jpg,.jpeg,.png,.webp"
          className="hidden"
          onChange={(e) => {
            if (e.target.files) void handle(e.target.files);
            e.target.value = "";
          }}
        />
      </div>

      {jobs.length > 0 && (
        <ul className="mt-3 space-y-1.5" aria-live="polite">
          {jobs.map((j) => (
            <li key={j.key} className="flex items-center gap-2 rounded-lg bg-bg px-3 py-2 text-xs">
              {j.status === "working" ? <LoaderCircle className="size-4 shrink-0 animate-spin text-ring" aria-hidden /> : <span className={cn("size-2 shrink-0 rounded-full", j.status === "done" ? "bg-success" : j.status === "error" ? "bg-error" : "bg-border")} aria-hidden />}
              <span className="min-w-0 flex-1 truncate text-fg" title={j.name}>{j.name}</span>
              <span className={cn("shrink-0", j.status === "error" ? "text-error" : "text-muted")}>
                {j.status === "waiting" ? "في الانتظار" : j.status === "working" ? `جاري المعالجة${j.note ? ` · ${j.note}` : ""}` : j.status === "done" ? `تم${j.note ? ` · ${j.note}` : ""}` : j.note}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

/* ─────────────────────────── instructions ─────────────────────────── */

function Instructions({ initial, guard }: { initial: string; guard: Guard }) {
  const [text, setText] = useState(initial);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");

  async function save() {
    setStatus("saving");
    try {
      await guard(() => call("/api/admin/instructions", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ text }) }));
      setStatus("saved");
    } catch {
      setStatus("error");
    }
  }

  return (
    <Section title="تعليمات إنّو" hint="شخصيته وأسلوبه وأي قواعد عايزه يلتزم بيها. بتتبعت للـ AI مع كل سؤال.">
      <textarea
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setStatus("idle");
        }}
        rows={6}
        placeholder="مثلاً: أنت إنّو، روبوت جامعة الابتكار. رحّب بالطلاب. لو سألوك عن مبنى اعرض صورته…"
        className="w-full rounded-xl border border-border bg-bg p-3 text-sm text-fg outline-none focus:border-ring"
      />
      <div className="mt-2 flex items-center gap-3">
        <button type="button" onClick={() => void save()} disabled={status === "saving"} className="flex h-10 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-white transition-colors hover:bg-primary-deep disabled:opacity-50">
          <Save className="size-4" aria-hidden /> حفظ
        </button>
        {status === "saved" && <span className="text-xs text-success">اتحفظت ✓</span>}
        {status === "error" && <span className="text-xs text-error">فشل الحفظ.</span>}
      </div>
    </Section>
  );
}

/* ─────────────────────────────── docs ─────────────────────────────── */

function DocList({ docs, guard, refresh }: { docs: Doc[]; guard: Guard; refresh: () => Promise<void> }) {
  async function remove(d: Doc) {
    if (!confirm(`مسح "${d.name}"؟ إنّو هينسى اللي فيه.`)) return;
    await guard(() => call(`/api/admin/docs/${d.id}`, { method: "DELETE" })).catch((e) => alert(e instanceof Error ? e.message : "فشل الحذف."));
    await refresh();
  }

  return (
    <Section title={`المعلومات (${docs.length})`}>
      {docs.length === 0 ? (
        <p className="text-sm text-muted">لسه مفيش ملفات. ارفع أول ملف من فوق.</p>
      ) : (
        <ul className="divide-y divide-border">
          {docs.map((d) => (
            <li key={d.id} className="flex items-center gap-3 py-2">
              <FileText className="size-5 shrink-0 text-ring" aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm text-fg" title={d.name}>{d.name}</p>
                <p className="text-xs text-muted">{KIND_LABEL[d.kind] ?? d.kind} · {d.chars.toLocaleString("ar-EG")} حرف · {d.chunks.toLocaleString("ar-EG")} جزء</p>
              </div>
              <button type="button" onClick={() => void remove(d)} aria-label={`مسح ${d.name}`} className="flex size-9 items-center justify-center rounded-lg text-muted transition-colors hover:text-error">
                <Trash2 className="size-4" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

/* ────────────────────────────── images ────────────────────────────── */

function ImageGrid({ images, guard, refresh }: { images: Img[]; guard: Guard; refresh: () => Promise<void> }) {
  return (
    <Section title={`الصور (${images.length})`} hint="إنّو بيختار الصورة من الوصف والكلمات المفتاحية. صلّح الوصف لو الـ AI غلط فيه.">
      {images.length === 0 ? (
        <p className="text-sm text-muted">لسه مفيش صور.</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {images.map((img) => (
            <ImageCard key={img.id} img={img} guard={guard} refresh={refresh} />
          ))}
        </div>
      )}
    </Section>
  );
}

function ImageCard({ img, guard, refresh }: { img: Img; guard: Guard; refresh: () => Promise<void> }) {
  const [caption, setCaption] = useState(img.caption);
  const [keywords, setKeywords] = useState(img.keywords.join("، "));
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const dirty = caption !== img.caption || keywords !== img.keywords.join("، ");

  async function save() {
    setStatus("saving");
    try {
      await guard(() =>
        call(`/api/admin/images/${img.id}`, {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ caption, keywords: keywords.split(/[,،]/).map((k) => k.trim()).filter(Boolean) }),
        }),
      );
      setStatus("saved");
      await refresh();
    } catch {
      setStatus("error");
    }
  }

  async function remove() {
    if (!confirm(`مسح الصورة "${img.name}"؟`)) return;
    await guard(() => call(`/api/admin/images/${img.id}`, { method: "DELETE" })).catch((e) => alert(e instanceof Error ? e.message : "فشل الحذف."));
    await refresh();
  }

  return (
    <article className="overflow-hidden rounded-xl border border-border bg-card">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`/api/kb/image/${img.id}`} alt={img.caption} loading="lazy" className="h-40 w-full bg-bg object-contain" />
      <div className="space-y-2 p-3">
        <p className="flex items-center gap-1.5 text-xs font-semibold text-fg">
          <ImageIcon className="size-4 shrink-0 text-ring" aria-hidden />
          <span className="truncate" title={img.name}>{img.name}</span>
        </p>
        <label className="block text-xs text-muted">
          الوصف
          <textarea value={caption} onChange={(e) => { setCaption(e.target.value); setStatus("idle"); }} rows={3} className="mt-1 w-full rounded-lg border border-border bg-bg p-2 text-sm text-fg outline-none focus:border-ring" />
        </label>
        <label className="block text-xs text-muted">
          كلمات مفتاحية (بينهم فاصلة)
          <input value={keywords} onChange={(e) => { setKeywords(e.target.value); setStatus("idle"); }} className="mt-1 h-9 w-full rounded-lg border border-border bg-bg px-2 text-sm text-fg outline-none focus:border-ring" />
        </label>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => void save()} disabled={!dirty || status === "saving"} className="flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-semibold text-white transition-colors hover:bg-primary-deep disabled:opacity-40">
            <Save className="size-3.5" aria-hidden /> حفظ
          </button>
          <button type="button" onClick={() => void remove()} className="flex h-9 items-center gap-1.5 rounded-lg border border-border px-3 text-xs text-muted transition-colors hover:border-error hover:text-error">
            <Trash2 className="size-3.5" aria-hidden /> مسح
          </button>
          {status === "saved" && <span className="text-xs text-success">اتحفظ ✓</span>}
          {status === "error" && <span className="text-xs text-error">فشل.</span>}
        </div>
      </div>
    </article>
  );
}
