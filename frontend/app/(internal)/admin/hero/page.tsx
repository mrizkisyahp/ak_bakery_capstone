import type { Metadata } from "next";
import { AdminHeroView } from "@/features/admin/components/admin-hero-view";

export const metadata: Metadata = {
  title: "Poster Hero",
};

export default function AdminHeroPage() {
  return <AdminHeroView />;
}
