"use client";

import { HeroSlidesManager } from "@/features/superadmin/components/hero-slides-manager";
import { useAdminStore } from "../context/admin-store";
import { AdminOwnerApprovalNote } from "./admin-ui";

export function AdminHeroView() {
  const {
    heroSlides,
    createHeroSlide,
    updateHeroSlide,
    toggleHeroSlideVisibility,
    moveHeroSlide,
    deleteHeroSlide,
  } = useAdminStore();

  return (
    <HeroSlidesManager
      slides={heroSlides}
      subtitle="Atur poster promo, urutan slide, dan status tampil carousel Hero di Landing Page sesuai arahan Owner."
      extraNotice={<AdminOwnerApprovalNote />}
      onCreate={createHeroSlide}
      onUpdate={updateHeroSlide}
      onToggleVisibility={toggleHeroSlideVisibility}
      onMove={moveHeroSlide}
      onDelete={deleteHeroSlide}
    />
  );
}
