import { Section } from "@/components/shared/section";
import {
  getSnackItems,
  getSnackPackages,
  getTodayJakartaDateKey,
  safely,
} from "@/features/landing/api";
import { SnackBoxOrderer } from "./snackbox-orderer";
import { SnackBoxTermsChip } from "./snackbox-terms-chip";

export async function SnackBoxSection() {
  const [packages, items, todayDateKey] = await Promise.all([
    safely(() => getSnackPackages()),
    safely(() => getSnackItems()),
    getTodayJakartaDateKey(),
  ]);

  return (
    <Section id="snackbox" title="Snack Box" action={<SnackBoxTermsChip />}>
      <SnackBoxOrderer
        packages={packages}
        items={items}
        todayDateKey={todayDateKey}
      />
    </Section>
  );
}
