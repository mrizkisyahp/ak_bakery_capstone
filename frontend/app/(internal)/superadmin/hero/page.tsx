import type { Metadata } from "next";
import { SuperadminHeroView } from "@/features/superadmin/components/superadmin-hero-view";

export const metadata: Metadata = {
  title: "Poster Hero",
};

export default function SuperadminHeroPage() {
  return <SuperadminHeroView />;
}
