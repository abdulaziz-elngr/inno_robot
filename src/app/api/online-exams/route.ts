import { type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/rbac";
import { handleApiError, ok } from "@/lib/api";
import { ownGroupFilter, resolveOwnTeacherId } from "@/lib/group-access";
import { loadParentContacts, whatsappUrl } from "@/lib/parent-contact";
import { examResultMessage, formatMessageDate } from "@/lib/parent-messages";
import { DEFAULT_TIME_ZONE } from "@/lib/tz";

export const dynamic = "force-dynamic";

interface Result { exam_id: number; title: string; student_id: string; score: number; max: number; submitted_at: Date }

/** Online exams and each student's best attempt, limited to the students the caller may see. */
export async function GET(request: NextRequest) {
  try {
    const ctx = await requirePermission("exams.view");
    const examId = Number(request.nextUrl.searchParams.get("examId")) || null;
    const teacher = await resolveOwnTeacherId(ctx);
    const students = await db.student.findMany({
      where: {
        organizationId: ctx.organizationId,
        deletedAt: null,
        ...(ctx.isOrgWide ? {} : { branchId: { in: ctx.branchIds } }),
        ...(teacher !== undefined ? { group: ownGroupFilter(teacher) } : {})
      },
      select: { id: true, fullName: true, studentCode: true, gender: true }
    });
    const byId = new Map(students.map((s) => [s.id, s]));

    const all = await db.$queryRaw<Result[]>`
      SELECT DISTINCT ON (r.exam_id, r.student_id) r.exam_id, e.title, r.student_id, r.submitted_at,
        (COALESCE(r.score, 0) + COALESCE(r.essay_score, 0))::float8 AS score,
        GREATEST(r.total, COALESCE((SELECT SUM(q.points) FROM online_exam.questions q WHERE q.exam_id = e.id), 0))::float8 AS max
      FROM online_exam.results r JOIN online_exam.exams e ON e.id = r.exam_id
      WHERE r.submitted_at IS NOT NULL
      ORDER BY r.exam_id, r.student_id, score DESC, r.submitted_at`;
    const results = all.filter((r) => byId.has(r.student_id));

    const exams = new Map<number, { id: number; title: string; count: number; last: Date }>();
    for (const r of results) {
      const e = exams.get(r.exam_id) ?? { id: r.exam_id, title: r.title, count: 0, last: r.submitted_at };
      e.count += 1;
      if (r.submitted_at > e.last) e.last = r.submitted_at;
      exams.set(r.exam_id, e);
    }

    const chosen = results.filter((r) => r.exam_id === examId).sort((a, b) => b.score - a.score);
    const contacts = await loadParentContacts(chosen.map((r) => r.student_id));
    const rows = chosen.map((r) => {
      const student = byId.get(r.student_id)!;
      const contact = contacts.get(r.student_id);
      const locale = contact?.locale ?? "ar";
      return {
        id: student.id,
        fullName: student.fullName,
        studentCode: student.studentCode,
        rank: 1 + chosen.filter((x) => x.score > r.score).length,
        score: r.score,
        max: r.max,
        percentage: r.max ? Math.round((r.score / r.max) * 100) : 0,
        whatsappUrl: whatsappUrl(
          contact,
          examResultMessage({
            locale,
            studentName: student.fullName,
            gender: student.gender,
            examName: r.title,
            examDate: formatMessageDate(r.submitted_at, locale, DEFAULT_TIME_ZONE),
            score: r.score,
            maxScore: r.max,
            subjectName: r.title
          })
        )
      };
    });

    return ok({ exams: [...exams.values()].sort((a, b) => b.last.getTime() - a.last.getTime()), students: rows });
  } catch (err) {
    return handleApiError("online-exams", err);
  }
}
