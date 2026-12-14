export type FeedbackPublicationStatus = "PENDING" | "PUBLISHED" | "HIDDEN";

export interface AdminProfile {
  id: string;
  fullName: string;
  username: string;
  email: string;
  phoneNumber: string;
  address: string;
  role: "ADMIN";
}

export interface AdminHeroSlideItem {
  id: string;
  version: number;
  title: string;
  altText: string;
  imageUrl: string | null;
  sortOrder: number;
  isPublished: boolean;
  updatedAt: string; // ISO 8601 WIB
}

export interface AdminProductItem {
  id: string;
  version: number;
  name: string;
  categorySlug: string;
  categoryLabel: string;
  unitPrice: number;
  imageUrl: string | null;
  isBestSeller: boolean;
  isPublished: boolean;
  updatedAt: string; // ISO 8601 WIB
}

export interface AdminSnackBoxItem {
  id: string;
  version: number;
  name: string;
  pricePerPiece: number;
  contents: string[];
  imageUrl: string | null;
  isPublished: boolean;
  updatedAt: string;
}

export interface AdminSnackItem {
  id: string;
  version: number;
  name: string;
  imageUrl: string | null;
  isPublished: boolean;
  updatedAt: string;
}

export interface AdminEventItem {
  id: string;
  version: number;
  name: string;
  location: string;
  startsAt: string; // ISO 8601 WIB
  endsAt: string; // ISO 8601 WIB (exclusive)
  periodCount: number;
  latestPeriodId?: string | null;
  feedbackPublicCode?: string | null;
  imageUrl: string | null;
  isPublished: boolean;
  updatedAt: string;
}

export interface AdminFeedbackItem {
  id: string;
  version: number;
  customerName: string;
  rating: number; // 1..5
  quote: string;
  sourceLabel: string;
  submittedAt: string;
  publicationStatus: FeedbackPublicationStatus;
  moderatedBy: string | null;
  moderatedAt: string | null;
}

export interface AdminActionResult {
  ok: boolean;
  message: string;
}
