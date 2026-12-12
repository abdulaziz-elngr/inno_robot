import type { Metadata } from "next";
import { Dashboard } from "@/components/admin/dashboard";

export const metadata: Metadata = { title: "لوحة تحكم إنّو", robots: { index: false, follow: false } };

export default function AdminPage() {
  return <Dashboard />;
}
