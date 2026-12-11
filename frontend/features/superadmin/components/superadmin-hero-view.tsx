"use client";

import { useSuperadminStore } from "../context/superadmin-store";
import { HeroSlidesManager } from "./hero-slides-manager";

export function SuperadminHeroView() {
  const {
    heroSlides,
    createHeroSlide,
    updateHeroSlide,
    toggleHeroSlideVisibility,
    moveHeroSlide,
    deleteHeroSlide,
  } = useSuperadminStore();

  return (
    <HeroSlidesManager
      slides={heroSlides}
      subtitle="Kelola poster promo, teks alternatif, urutan slide, dan visibilitas carousel Hero di Landing Page. Setiap perubahan tercatat di Audit Log."
      onCreate={createHeroSlide}
      onUpdate={updateHeroSlide}
      onToggleVisibility={toggleHeroSlideVisibility}
      onMove={moveHeroSlide}
      onDelete={deleteHeroSlide}
    />
  );
}
