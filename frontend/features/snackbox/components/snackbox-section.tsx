import { Section } from "@/components/shared/section";
import {
  getPublicWhatsAppConfig,
  getSnackItems,
  getSnackPackages,
  getTodayJakartaDateKey,
  safely,
} from "@/features/landing/api";
import { SnackBoxOrderer } from "./snackbox-orderer";
import { SnackBoxTermsChip } from "./snackbox-terms-chip";

export async function SnackBoxSection() {
  const [packages, items, todayDateKey, waConfig] = await Promise.all([
    safely(() => getSnackPackages(), "snack-packages"),
    safely(() => getSnackItems(), "snack-items"),
    getTodayJakartaDateKey(),
    getPublicWhatsAppConfig(),
  ]);

  return (
    <Section
      id="snackbox"
      title="Snack Box"
      subtitle="Pilih paket siap pesan atau susun isian custom untuk rapat, pengajian, dan acara instansi."
      action={<SnackBoxTermsChip />}
    >
      <SnackBoxOrderer
        packages={packages}
        items={items}
        todayDateKey={todayDateKey}
        whatsappNumber={waConfig.whatsappNumber}
      />
    </Section>
  );
}
