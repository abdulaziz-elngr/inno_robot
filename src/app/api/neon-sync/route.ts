import { type NextRequest } from "next/server";
import { readFile, writeFile } from "fs/promises";
import path from "path";
import { z } from "zod";
import { requirePermission } from "@/lib/rbac";
import { handleApiError, ok, readJson, BusinessRuleError } from "@/lib/api";
import { pushToNeon, pullOnlineExams } from "@/lib/neon-push";

export const dynamic = "force-dynamic";

// The same file SYNC-NEON.bat reads, so the password never goes into the database.
const FILE = path.join(process.cwd(), "..", "neon-url.txt");
const read = async () => (await readFile(FILE, "utf8").catch(() => "")).trim();
const local = () => !process.env.VERCEL && /@(127\.0\.0\.1|localhost)[:/]/.test(process.env.DATABASE_URL ?? "");
const schema = z.object({ action: z.enum(["save", "push", "pull"]), url: z.string().trim().max(500).optional() });
let running = false;

export async function GET() {
  try {
    await requirePermission("settings.manage");
    const url = await read();
    return ok({ available: local(), masked: url.replace(/(:\/\/[^:]+:)[^@]+@/, "$1****@") });
  } catch (err) {
    return handleApiError("neon-sync.get", err);
  }
}

export async function POST(request: NextRequest) {
  try {
    await requirePermission("settings.manage");
    if (!local()) throw new BusinessRuleError("متاح على سيرفر اللاب بس.");
    const body = await readJson(request, schema);
    if (body.action === "save") {
      if (!/^postgres(ql)?:\/\/[^:\s]+:[^@\s*]+@[\w.-]+\.neon\.tech(:\d+)?\/\S+$/.test(body.url ?? "")) {
        throw new BusinessRuleError("لينك Neon مش صحيح.");
      }
      await writeFile(FILE, body.url!, "utf8");
      return ok({ saved: true });
    }
    const url = await read();
    if (!url) throw new BusinessRuleError("حط لينك Neon في الإعدادات الأول.");
    if (running) throw new BusinessRuleError("فيه إرسال شغال دلوقتي.");
    running = true;
    try {
      return ok(await (body.action === "pull" ? pullOnlineExams(url) : pushToNeon(url)));
    } finally {
      running = false;
    }
  } catch (err) {
    return handleApiError("neon-sync.post", err);
  }
}
