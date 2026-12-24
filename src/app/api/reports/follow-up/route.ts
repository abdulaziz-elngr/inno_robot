import { db } from "@/lib/db";
import { requirePermission } from "@/lib/rbac";
import { handleApiError, ok } from "@/lib/api";
import { ownGroupFilter, resolveOwnTeacherId } from "@/lib/group-access";
import { loadParentContacts, whatsappUrl } from "@/lib/parent-contact";

export const dynamic = "force-dynamic";

/** Every active student with absence, lateness, unpaid months and weak results (below 50%, last 60 days). */
export async function GET() {
  try {
    const ctx = await requirePermission("reports.view");
    const teacher = await resolveOwnTeacherId(ctx);
    const student = {
      organizationId: ctx.organizationId,
      deletedAt: null,
      status: "ACTIVE" as const,
      ...(ctx.isOrgWide ? {} : { branchId: { in: ctx.branchIds } }),
      ...(teacher !== undefined ? { group: ownGroupFilter(teacher) } : {})
    };
    const since = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000);
    const now = new Date();
    const fees = ctx.permissions.has("subscriptions.view") || ctx.permissions.has("payments.view");
    const [students, attendance, subs, recitations, exams, online] = await Promise.all([
      db.student.findMany({
        where: student,
        orderBy: { fullName: "asc" },
        select: { id: true, fullName: true, studentCode: true, groupId: true, group: { select: { name: true, grade: { select: { name: true, stage: { select: { name: true } } } } } } }
      }),
      db.attendance.groupBy({ by: ["studentId", "type"], where: { student, deletedAt: null, type: { in: ["ABSENT", "LATE"] } }, _count: { _all: true } }),
      fees
        ? db.subscription.findMany({
            where: {
              student,
              status: { in: ["UNPAID", "PARTIAL", "OVERDUE"] },
              OR: [{ periodYear: { lt: now.getFullYear() } }, { periodYear: now.getFullYear(), periodMonth: { lte: now.getMonth() + 1 } }]
            },
            select: { studentId: true, periodYear: true, periodMonth: true }
          })
        : Promise.resolve([]),
      db.recitation.findMany({ where: { student, date: { gte: since } }, select: { studentId: true, score: true, maxScore: true, status: true } }),
      db.examResult.findMany({ where: { student, isAbsent: false, score: { not: null }, exam: { deletedAt: null, date: { gte: since } } }, select: { studentId: true, score: true, exam: { select: { maxScore: true } } } }),
      db.$queryRaw<{ student_id: string }[]>`
        SELECT DISTINCT student_id FROM online_exam.results
        WHERE submitted_at >= ${since} AND total > 0 AND (COALESCE(score, 0) + COALESCE(essay_score, 0)) < total * 0.5`.catch(() => [])
    ]);

    // Booklets each student owes: his own rows, plus open reservations of his group that have no row yet.
    const reservations = ctx.permissions.has("books.view")
      ? await db.bookReservation.findMany({
          where: { organizationId: ctx.organizationId, status: { not: "CANCELLED" } },
          select: { title: true, kind: true, status: true, groupId: true, bookPrice: true, items: { where: { student }, select: { studentId: true, price: true, discount: true, paidAmount: true, status: true } } }
        })
      : [];
    const booksByRes = reservations.map((r) => ({ ...r, byStudent: new Map(r.items.map((i) => [i.studentId, i])) }));
    const booksOf = (id: string, groupId: string) =>
      booksByRes.flatMap((r) => {
        const i = r.byStudent.get(id);
        if (!i && !(r.status === "OPEN" && r.groupId === groupId)) return [];
        const paid = Number(i?.paidAmount ?? 0);
        const remaining = Math.max(0, Number(i?.price ?? r.bookPrice) - Number(i?.discount ?? 0) - paid);
        return [{ title: r.title, kind: r.kind, status: i?.status ?? "UNPAID", paid, remaining }];
      });

    const count = (id: string, type: string) => attendance.find((a) => a.studentId === id && a.type === type)?._count._all ?? 0;
    const months = new Map<string, Set<string>>();
    for (const s of subs) months.set(s.studentId, (months.get(s.studentId) ?? new Set()).add(`${s.periodMonth}/${s.periodYear}`));
    const weakRecitation = new Set(recitations.filter((r) => r.status === "NOT_COMPLETED" || (r.score !== null && Number(r.score) < Number(r.maxScore) * 0.5)).map((r) => r.studentId));
    const weakExam = new Set(exams.filter((r) => Number(r.score) < Number(r.exam.maxScore) * 0.5).map((r) => r.studentId));
    const weakOnline = new Set(online.map((r) => r.student_id));
    const contacts = await loadParentContacts(students.map((s) => s.id));

    return ok({
      students: students.map((s) => {
        const absent = count(s.id, "ABSENT");
        const late = count(s.id, "LATE");
        const unpaid = [...(months.get(s.id) ?? [])];
        const books = booksOf(s.id, s.groupId);
        const due = books.filter((b) => b.remaining > 0).map((b) => `${b.title} (المتبقي ${b.remaining} ج)`).join("، ");
        const link = (text: string) => whatsappUrl(contacts.get(s.id), `السلام عليكم، ولي أمر الطالب/ة ${s.fullName}: ${text}`);
        return {
          id: s.id,
          fullName: s.fullName,
          studentCode: s.studentCode,
          stage: s.group.grade.stage.name,
          grade: s.group.grade.name,
          group: s.group.name,
          absent,
          late,
          unpaid,
          books,
          recitation: weakRecitation.has(s.id),
          exam: weakExam.has(s.id),
          online: weakOnline.has(s.id),
          links: {
            all: link("برجاء التواصل مع السنتر للمتابعة."),
            absent: link(`عدد الحصص التي تغيبها ${absent}. برجاء المتابعة.`),
            late: link(`عدد مرات التأخير ${late}. برجاء الالتزام بالموعد.`),
            unpaid: link(`يوجد اشتراك غير مسدد عن: ${unpaid.join("، ")}.`),
            books: link(`لم يتم سداد ثمن: ${due}.`),
            recitation: link("مستوى التسميع يحتاج إلى متابعة."),
            exam: link("درجة الامتحان أقل من 50% ويحتاج إلى متابعة."),
            online: link("درجة الامتحان الأونلاين أقل من 50% ويحتاج إلى متابعة.")
          }
        };
      })
    });
  } catch (err) {
    return handleApiError("reports.follow-up", err);
  }
}
