import {
  ArrowLeft,
  Cookie,
  Database,
  Lock,
  MessageCircle,
  ShieldCheck,
  UserCheck,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { CookiePreferencesTrigger } from "@/components/shared/cookie-consent-banner";
import { ButtonLink } from "@/components/ui/button-link";
import { siteConfig } from "@/config/site";
import { getPublicWhatsAppConfig } from "@/features/landing/api";

export const metadata: Metadata = {
  title: "Kebijakan Privasi",
  description:
    "Kebijakan privasi dan penggunaan cookie resmi AK Bakery (Adis Kirani Bakery) terkait pemesanan snack box, testimoni pelanggan, dan asisten virtual AKIRA.",
  alternates: {
    canonical: "/kebijakan-privasi",
  },
};

const COOKIE_ITEMS = [
  {
    name: "ak_chat_session",
    category: "Esensial (HttpOnly Cookie)",
    purpose:
      "Menjaga kesinambungan sesi obrolan Anda dengan asisten virtual AKIRA agar riwayat percakapan tidak hilang saat halaman dimuat ulang.",
    retention: "Aktif sementara sesuai kebijakan retensi sesi server.",
  },
  {
    name: "ak_bakery_chat_history_v1",
    category: "Esensial (Session Storage)",
    purpose:
      "Menyimpan pratinjau riwayat percakapan AKIRA di tab browser Anda selama sesi kunjungan berlangsung.",
    retention: "Otomatis terhapus saat tab browser ditutup atau saat Anda menekan tombol mulai percakapan baru.",
  },
  {
    name: "ak_bakery_cookie_consent_v1",
    category: "Esensial (Local Storage)",
    purpose:
      "Mengingat pilihan persetujuan cookie Anda (Hanya Esensial atau Setuju Semua) agar pemberitahuan tidak muncul berulang kali.",
    retention: "Hingga Anda mengubah preferensi atau membersihkan data browser.",
  },
  {
    name: "Cookie Sesi Portal Internal",
    category: "Esensial · Khusus Staf (HttpOnly)",
    purpose:
      "Hanya digunakan untuk autentikasi aman Owner, Admin Konten, dan SPG yang masuk melalui halaman /login. Tidak dibuat untuk pengunjung umum.",
    retention: "Berakhir saat keluar (logout) atau masa sesi habis.",
  },
  {
    name: "Embed Peta Google Maps",
    category: "Layanan Pihak Ketiga (Opsional)",
    purpose:
      "Menampilkan peta interaktif lokasi AK Kitchen Cinere, Depok pada bagian lokasi. Tunduk pada Kebijakan Privasi Google.",
    retention: "Dikelola langsung oleh Google LLC.",
  },
] as const;

export default async function PrivacyPolicyPage() {
  const { kitchen } = siteConfig;
  const waConfig = await getPublicWhatsAppConfig();

  return (
    <article className="px-4 py-8 md:px-8 md:py-14">
      <div className="mx-auto max-w-4xl space-y-8">
        {/* Navigasi kembali & header */}
        <div>
          <Link
            href="/"
            className="hit-target inline-flex items-center gap-1.5 type-secondary font-bold text-primary hover:underline"
          >
            <ArrowLeft aria-hidden="true" className="size-4" />
            <span>Kembali ke Beranda</span>
          </Link>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-secondary/30 bg-surface-card px-3 py-1 type-meta font-bold text-secondary">
              <ShieldCheck aria-hidden="true" className="size-3.5" />
              Transparansi Data Pelanggan
            </span>
            <span className="type-meta text-muted">
              Terakhir diperbarui: Desember 2026
            </span>
          </div>

          <h1 className="mt-3 type-hero text-ink">
            Kebijakan Privasi &amp; Penggunaan Cookie
          </h1>
          <p className="mt-3 max-w-prose type-body text-muted">
            AK Bakery (Adis Kirani Bakery) menghormati privasi setiap pelanggan
            dan pengunjung situs kami. Halaman ini menjelaskan secara jujur data
            apa saja yang kami proses, mengapa data tersebut diperlukan, serta
            kendali penuh yang Anda miliki.
          </p>
        </div>

        {/* Ringkasan Cepat 3 Poin */}
        <section
          aria-label="Ringkasan komitmen privasi"
          className="grid gap-3 sm:grid-cols-3"
        >
          <div className="rounded-panel border border-ink/12 bg-surface-card p-4">
            <Lock aria-hidden="true" className="size-5 text-primary" />
            <h2 className="mt-2 type-label text-ink">Tanpa Jual Data</h2>
            <p className="mt-1 type-meta text-muted">
              Kami tidak pernah menjual, menyewakan, atau membagikan data
              pelanggan kepada broker data maupun pengiklan.
            </p>
          </div>
          <div className="rounded-panel border border-ink/12 bg-surface-card p-4">
            <Cookie aria-hidden="true" className="size-5 text-secondary" />
            <h2 className="mt-2 type-label text-ink">Tanpa Cookie Iklan</h2>
            <p className="mt-1 type-meta text-muted">
              Situs ini tidak memasang pixel pelacakan iklan lintas situs.
              Cookie hanya digunakan untuk fungsi dasar layanan.
            </p>
          </div>
          <div className="rounded-panel border border-ink/12 bg-surface-card p-4">
            <UserCheck aria-hidden="true" className="size-5 text-success" />
            <h2 className="mt-2 type-label text-ink">Kendali di Tangan Anda</h2>
            <p className="mt-1 type-meta text-muted">
              Anda dapat mengubah preferensi cookie atau meminta penghapusan
              ulasan &amp; data pribadi Anda kapan saja.
            </p>
          </div>
        </section>

        {/* 1. Data yang Kami Kumpulkan */}
        <section className="space-y-3 rounded-panel border border-ink/12 bg-surface-card p-5 md:p-6">
          <div className="flex items-center gap-2">
            <Database aria-hidden="true" className="size-5 text-primary" />
            <h2 className="type-display text-ink">
              1. Data yang Kami Kumpulkan &amp; Tujuannya
            </h2>
          </div>

          <ul className="space-y-3 pt-1 type-secondary text-ink">
            <li>
              <strong>Pemesanan Snack Box via WhatsApp:</strong> Nama
              pelanggan/instansi, jumlah box, tanggal acara, dan pilihan metode
              pembayaran yang Anda isi pada formulir Snack Box disusun langsung
              menjadi draf pesan menuju WhatsApp resmi AK Bakery untuk
              mempermudah konfirmasi pesanan Anda.
            </li>
            <li>
              <strong>Formulir Testimoni &amp; Ulasan Pelanggan:</strong> Nama,
              asal instansi (opsional), penilaian bintang, sumber informasi, dan
              isi ulasan disimpan di server kami. Ulasan hanya akan ditampilkan
              pada halaman utama setelah melalui moderasi tim AK Bakery.
            </li>
            <li>
              <strong>Percakapan Asisten Virtual AI (AKIRA):</strong> Pertanyaan
              yang Anda kirimkan ke AKIRA diproses untuk memberikan informasi
              produk, paket snack box, dan jadwal event. Riwayat sesi disimpan
              secara terbatas untuk menjaga konteks obrolan serta membantu tim
              kami meningkatkan akurasi informasi layanan, dan dihapus secara
              berkala sesuai kebijakan retensi server.
            </li>
            <li>
              <strong>Transaksi Booth &amp; Operasional Internal:</strong> Nama
              dan nomor WhatsApp pelanggan pada transaksi booth bersifat
              opsional dan hanya digunakan untuk pencatatan bukti pesanan.
            </li>
          </ul>
        </section>

        {/* 2. Rincian Cookie & Penyimpanan Lokal */}
        <section className="space-y-4 rounded-panel border border-ink/12 bg-surface-card p-5 md:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Cookie aria-hidden="true" className="size-5 text-secondary" />
              <h2 className="type-display text-ink">
                2. Penggunaan Cookie &amp; Penyimpanan Browser
              </h2>
            </div>

            <CookiePreferencesTrigger
              label="Ubah Preferensi Cookie"
              className="hit-target inline-flex items-center gap-1.5 rounded-control border border-primary/50 bg-surface-warm/60 px-3.5 type-meta font-bold text-primary transition-colors duration-150 hover:bg-primary hover:text-cream"
            />
          </div>

          <p className="type-secondary text-muted">
            Berikut daftar transparan seluruh cookie dan penyimpanan lokal yang
            berjalan pada situs AK Bakery:
          </p>

          <div className="space-y-3">
            {COOKIE_ITEMS.map((item) => (
              <div
                key={item.name}
                className="rounded-control border border-ink/10 bg-surface-subtle/50 p-3.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <code className="rounded bg-surface-card px-2 py-0.5 font-mono text-xs font-bold text-ink">
                    {item.name}
                  </code>
                  <span className="rounded-full bg-secondary/12 px-2.5 py-0.5 text-[11px] font-bold text-secondary">
                    {item.category}
                  </span>
                </div>
                <p className="mt-2 type-secondary text-ink">{item.purpose}</p>
                <p className="mt-1 type-meta text-muted">
                  Masa simpan: {item.retention}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* 3. Keamanan, Retensi & Hak Subjek Data */}
        <section className="space-y-3 rounded-panel border border-ink/12 bg-surface-card p-5 md:p-6">
          <div className="flex items-center gap-2">
            <ShieldCheck aria-hidden="true" className="size-5 text-success" />
            <h2 className="type-display text-ink">
              3. Keamanan Data &amp; Hak Anda
            </h2>
          </div>

          <p className="type-secondary text-ink">
            Seluruh pertukaran data dilindungi enkripsi HTTPS, kebijakan
            Content-Security-Policy (CSP), serta pembatasan akses berbasis peran
            (RBAC). Sejalan dengan prinsip Pelindungan Data Pribadi (UU PDP No.
            27 Tahun 2022), Anda berhak untuk:
          </p>
          <ul className="list-disc space-y-1.5 pl-5 type-secondary text-ink">
            <li>
              Mengetahui informasi data pribadi atau testimoni yang tersimpan di
              sistem kami.
            </li>
            <li>
              Meminta koreksi, penyembunyian, atau penghapusan testimoni maupun
              data kontak yang pernah Anda kirimkan.
            </li>
            <li>
              Mengubah pilihan persetujuan cookie kapan saja melalui tombol{" "}
              <strong>Preferensi Cookie</strong> di bagian bawah setiap halaman.
            </li>
          </ul>
        </section>

        {/* 4. Kontak Pengelola Data */}
        <section className="rounded-panel border border-warning/50 bg-surface-warm/50 p-5 md:p-6">
          <h2 className="type-heading text-ink">
            Pertanyaan atau Permintaan Penghapusan Data?
          </h2>
          <p className="mt-1.5 type-secondary text-muted">
            Hubungi tim pengelola {siteConfig.name} di {kitchen.name},{" "}
            {kitchen.street}, {kitchen.district}, {kitchen.city},{" "}
            {kitchen.province} {kitchen.postalCode}, atau langsung melalui
            WhatsApp resmi kami:
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <ButtonLink
              href={`https://wa.me/${waConfig.whatsappNumber}?text=${encodeURIComponent("Halo AK Bakery, saya ingin menanyakan perihal Kebijakan Privasi / data pribadi saya.")}`}
              external
            >
              <MessageCircle aria-hidden="true" className="size-4 shrink-0" />
              <span>Hubungi via WhatsApp ({waConfig.displayPhone})</span>
            </ButtonLink>
            <CookiePreferencesTrigger
              label="Atur Preferensi Cookie"
              className="hit-target inline-flex items-center gap-1.5 rounded-control border border-ink/30 bg-surface-card px-4 type-secondary font-bold text-ink transition-colors duration-150 hover:bg-surface-subtle"
            />
          </div>
        </section>
      </div>
    </article>
  );
}
