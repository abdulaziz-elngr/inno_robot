"use client";

import { useState } from "react";
import { apiDelete, useApi } from "@/lib/client";
import { Badge, DataTable, EmptyState, ErrorNotice, PageHeader } from "@/components/ui";
import { Icon } from "@/components/Icon";
import { usePermissions } from "@/components/PermissionsProvider";

const FILTERS = { all: "كل الطلاب", absent: "غياب كتير", late: "تأخير", unpaid: "مدفعش", books: "مذكرات غير مدفوعة", recitation: "تسميع ضعيف", exam: "امتحان ضعيف", online: "أونلاين ضعيف" };
type Filter = keyof typeof FILTERS;
interface Book { title: string; kind: "BOOK" | "NOTES"; status: string; paid: number; remaining: number }
interface Student { id: string; fullName: string; studentCode: string; stage: string; grade: string; group: string; absent: number; late: number; unpaid: string[]; books: Book[]; recitation: boolean; exam: boolean; online: boolean; links: Record<Filter, string | null> }

export default function StudentFollowUpPage() {
  const [filter, setFilter] = useState<Filter>("all");
  const [min, setMin] = useState(3);
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const { data, error, loading } = useApi<{ students: Student[] }>("/api/reports/follow-up", [version]);
  const canDelete = usePermissions().has("students.delete");

  const matches = (s: Student, f: Filter) =>
    f === "all" || (f === "absent" ? s.absent >= min : f === "late" ? s.late >= min : f === "unpaid" ? s.unpaid.length > 0 : f === "books" ? s.books.some((b) => b.remaining > 0) : s[f]);
  const students = (data?.students ?? []).filter((s) => `${s.fullName} ${s.studentCode}`.includes(search.trim()));
  const tree = new Map<string, Map<string, Student[]>>();
  for (const s of students.filter((x) => matches(x, filter))) {
    const grade = `${s.stage} — ${s.grade}`;
    const groups = tree.get(grade) ?? new Map<string, Student[]>();
    groups.set(s.group, [...(groups.get(s.group) ?? []), s]);
    tree.set(grade, groups);
  }

  async function remove(s: Student) {
    const reason = window.prompt(`سبب حذف ${s.fullName}؟`);
    if (!reason) return;
    try {
      await apiDelete(`/api/students/${s.id}`, { reason });
      setVersion((v) => v + 1);
    } catch (err) {
      window.alert((err as Error).message);
    }
  }

  const bookBadge = (b: Book) =>
    b.remaining <= 0 ? <Badge tone="success">مدفوعة</Badge>
    : b.paid > 0 ? <Badge tone="warning">دفع {b.paid} وباقي {b.remaining}</Badge>
    : <Badge tone="danger">مدفعش {b.remaining}</Badge>;
  const num = (n: number) => (n >= min ? <Badge tone="danger">{n}</Badge> : n);

  return (
    <div className="space-y-4" dir="rtl">
      <PageHeader title="تقارير الطلاب" description="متابعة الحضور والمصاريف والمذكرات ومستوى الطلاب" />
      <ErrorNotice message={error} />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {(Object.keys(FILTERS) as Filter[]).map((f) => (
          <button key={f} aria-pressed={filter === f} onClick={() => setFilter(f)} className={`card p-3 text-start transition hover:border-tecno-gold ${filter === f ? "!border-tecno-gold ring-2 ring-tecno-gold" : ""}`}>
            <span className="block text-xs opacity-60">{FILTERS[f]}</span>
            <span className="mt-1 block text-2xl font-bold">{students.filter((s) => matches(s, f)).length}</span>
          </button>
        ))}
      </div>
      <div className="card flex flex-wrap items-center gap-3 p-3">
        <div className="relative min-w-[14rem] flex-1">
          <Icon name="search" className="pointer-events-none absolute start-3 top-2.5 h-4 w-4 opacity-40" />
          <input className="input !ps-9" placeholder="ابحث بالاسم أو الكود" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <label className="flex items-center gap-2 text-sm">الغياب/التأخير الكتير من
          <input type="number" min={1} className="input !w-20" value={min} onChange={(e) => setMin(Number(e.target.value) || 1)} /> مرات
        </label>
      </div>
      {loading && <p className="text-sm opacity-60">جاري التحميل…</p>}
      {data && tree.size === 0 && <EmptyState title="مفيش طلاب مطابقين" description="غيّر الفلتر أو كلمة البحث" />}
      {[...tree].map(([grade, groups]) => (
        <section key={grade} className="space-y-2">
          <h2 className="border-s-4 border-tecno-gold ps-3 font-bold">{grade}</h2>
          {[...groups].map(([group, list]) => {
            const key = grade + group;
            const isOpen = !!search.trim() || open === key;
            return (
              <div key={group} className="space-y-2">
                <button aria-expanded={isOpen} className="card flex w-full items-center justify-between gap-3 p-3 text-start font-bold" onClick={() => setOpen(open === key ? null : key)}>
                  <span className="flex items-center gap-2">{group} <Badge tone="brand">{list.length} طالب</Badge></span>
                  <Icon name="chevron" className={`h-5 w-5 transition-transform ${isOpen ? "rotate-180" : ""}`} />
                </button>
                {isOpen && (
                  <DataTable columns={["الطالب", "غياب", "تأخير", "شهور غير مدفوعة", "المذكرات والكتب", "ملاحظات", "إجراءات"]} loading={false} isEmpty={false} emptyTitle="">
                    {list.map((s) => (
                      <tr key={s.id} className="border-t border-black/5 align-top dark:border-white/10">
                        <td className="p-3 font-semibold">{s.fullName}<span className="block font-mono text-xs font-normal opacity-50">{s.studentCode}</span></td>
                        <td className="p-3">{num(s.absent)}</td>
                        <td className="p-3">{num(s.late)}</td>
                        <td className="p-3">{s.unpaid.length ? <div className="flex flex-wrap gap-1">{s.unpaid.map((m) => <Badge key={m} tone="danger">{m}</Badge>)}</div> : "—"}</td>
                        <td className="p-3">
                          {s.books.length ? s.books.map((b, i) => (
                            <div key={i} className="mb-1 flex flex-wrap items-center gap-1">
                              <span className="text-xs">{b.kind === "NOTES" ? "مذكرة" : "كتاب"} {b.title}</span> {bookBadge(b)}
                            </div>
                          )) : "—"}
                        </td>
                        <td className="p-3"><div className="flex flex-wrap gap-1">{(["recitation", "exam", "online"] as const).filter((k) => s[k]).map((k) => <Badge key={k} tone="warning">{FILTERS[k]}</Badge>)}</div></td>
                        <td className="p-3">
                          <div className="flex flex-wrap gap-2">
                            {s.links[filter] && <a href={s.links[filter]!} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-white hover:bg-emerald-700"><Icon name="chat" /> واتساب</a>}
                            {canDelete && <button onClick={() => remove(s)} className="btn-secondary gap-1 !px-3 !py-1.5 text-red-600"><Icon name="trash" /> حذف</button>}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </DataTable>
                )}
              </div>
            );
          })}
        </section>
      ))}
    </div>
  );
}
