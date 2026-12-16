export interface Paginated<T> {
  items: T[];
  page: number;
  totalPages: number;
}

export interface ProductCategory {
  id?: string;
  slug: string;
  label: string;
}

export interface Product {
  id: string;
  name: string;
  category: string;
  composition: string | null;
  description: string | null;
  price: number;
  isAvailable?: boolean;
  imageUrl: string | null;
  galleryImages?: string[];
}

export interface BestSeller {
  id: string;
  name: string;
  description: string | null;
  imageUrl: string | null;
}

export interface HeroSlide {
  id: string;
  imageUrl: string;
  alt: string;
}

export interface EventPeriodRecord {
  id: string;
  startDate: string; // ISO 8601
  endDate: string; // ISO 8601 (eksklusif)
  location: string;
}

export interface EventTopProduct {
  id: string;
  name: string;
  imageUrl: string | null;
}

export interface EventItem {
  id: string;
  title: string;
  startDate: string;
  endDate: string; // ISO 8601
  location: string;
  imageUrl: string | null;
  imageAlt: string;
  periods?: EventPeriodRecord[];
  topProducts?: EventTopProduct[];
}

export interface Testimonial {
  id: string;
  author: string;
  quote: string;
  rating?: number;
}

export interface SnackItem {
  id: string;
  name: string;
  imageUrl: string | null;
}

export interface SnackPackage {
  id: string;
  name: string;
  pricePerPiece: number;
  contents: string[];
  imageUrl: string | null;
}
