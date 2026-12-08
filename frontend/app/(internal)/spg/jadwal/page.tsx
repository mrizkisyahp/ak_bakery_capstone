import type { Metadata } from "next";
import { SpgScheduleView } from "@/features/spg/components/spg-schedule-view";

export const metadata: Metadata = {
  title: "Jadwal Event | AK Bakery SPG",
};

export default function SpgSchedulePage() {
  return <SpgScheduleView />;
}
