"use client";

import { useState } from "react";
import { useApi } from "@/lib/client";
import { Badge, DataTable, EmptyState, ErrorNotice, PageHeader, StatCard } from "@/components/ui";
import { Icon } from "@/components/Icon";
import { NeonSync } from "@/components/NeonSync";

interface Data {
  exams: { id: number; title: string; count: number }[];
  students: { id: string; fullName: string; studentCode: string; rank: number; score: number; max: number; percentage: number; whatsappUrl: string | null }[];
}

export default function OnlineExamsPage() {
  const [examId, setExamId] = useState<number | null>(null);
  const [search, setSearch] = useState("");
  const [version, setVersion] = useState(0);
  const { data, error, loading } = useApi<Data>(`/api/online-exams${examId ? `?examId=${examId}` : ""}`, [version]);
  const students = data?.students ?? [];
  const rows = students.filter((r) => `${r.fullName} ${r.studentCode}`.includes(search.trim()));

  const passed = students.filter((s) => s.percentage >= 50).length;
  const average = students.length ? Math.round(students.reduce((a, s) => a + s.percentage, 0) / students.length) : 0;
  const medal = ["bg-tecno-gold text-tecno-ink", "bg-slate-300 text-slate-900", "bg-orange-400 text-orange-950"];

  return (
    <div className="space-y-4" dir="rtl">
      <PageHeader title="الامتحانات الأونلاين" description="نتايج الطلاب وترتيبهم وإرسالها لولي الأمر" />
      <NeonSync mode="pull" onDone={() => setVersion((v) => v + 1)} />
      <ErrorNotice message={error} />
      {loading && <p className="text-sm opacity-60">جاري التحميل…</p>}
      {data && data.exams.length === 0 && <EmptyState title="مفيش نتايج امتحانات أونلاين لسه" />}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {data?.exams.map((e) => (
          <button key={e.id} aria-pressed={examId === e.id} onClick={() => { setExamId(e.id); setSearch(""); }} className={`card p-4 text-start transition hover:border-tecno-gold ${examId === e.id ? "!border-tecno-gold ring-2 ring-tecno-gold" : ""}`}>
            <p className="mb-2 font-bold">{e.title}</p>
            <Badge tone="brand">{e.count} طالب</Badge>
          </button>
        ))}
      </div>
      {!examId && !!data?.exams.length && <p className="text-sm opacity-60">اختار امتحان علشان تشوف النتايج</p>}
      {students.length > 0 && (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label="عدد الطلاب" value={students.length} />
            <StatCard label="متوسط الدرجات" value={`${average}%`} />
            <StatCard label="ناجحين" value={passed} tone="positive" />
            <StatCard label="أقل من 50%" value={students.length - passed} tone="negative" />
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            {students.slice(0, 3).map((s) => (
              <div key={s.id} className="card flex items-center gap-3 p-4">
                <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-lg font-bold ${medal[s.rank - 1] ?? medal[2]}`}>{s.rank}</span>
                <div className="min-w-0">
                  <p className="truncate font-bold">{s.fullName}</p>
                  <p className="text-sm opacity-60">{s.score} من {s.max} ({s.percentage}%)</p>
                </div>
              </div>
            ))}
          </div>
          <div className="relative">
            <Icon name="search" className="pointer-events-none absolute start-3 top-2.5 h-4 w-4 opacity-40" />
            <input className="input !ps-9" placeholder="ابحث بالاسم أو الكود" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <DataTable columns={["الترتيب", "الطالب", "الدرجة", "النسبة", "ولي الأمر"]} loading={false} isEmpty={rows.length === 0} emptyTitle="مفيش طالب بالاسم أو الكود ده">
            {rows.map((r) => (
              <tr key={r.id} className="border-t border-black/5 dark:border-white/10">
                <td className="p-3 font-bold">{r.rank}</td>
                <td className="p-3 font-semibold">{r.fullName}<span className="block font-mono text-xs font-normal opacity-50">{r.studentCode}</span></td>
                <td className="p-3">{r.score} من {r.max}</td>
                <td className="p-3">
                  <div className="flex items-center gap-2">
                    <div className="h-2 w-24 overflow-hidden rounded-full bg-black/10 dark:bg-white/10"><div className={`h-full ${r.percentage >= 50 ? "bg-emerald-500" : "bg-red-500"}`} style={{ width: `${Math.min(100, r.percentage)}%` }} /></div>
                    <span>{r.percentage}%</span>
                  </div>
                </td>
                <td className="p-3">
                  {r.whatsappUrl ? <a href={r.whatsappUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-white hover:bg-emerald-700"><Icon name="chat" /> واتساب</a> : <span className="opacity-40">مفيش رقم</span>}
                </td>
              </tr>
            ))}
          </DataTable>
        </>
      )}
    </div>
  );
}
