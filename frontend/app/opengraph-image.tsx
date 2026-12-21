import { readFile } from "node:fs/promises";
import path from "node:path";
import { ImageResponse } from "next/og";

export const alt =
  "AK Bakery (Adiskirani Bakery) — Roti Segar & Snack Box Depok. Pesan Snack Box Sekarang.";

export const size = {
  width: 1200,
  height: 630,
};

export const contentType = "image/png";

async function loadLogoDataUrl(): Promise<string | null> {
  try {
    const iconPath = path.join(process.cwd(), "app", "icon.png");
    const buffer = await readFile(iconPath);
    return `data:image/png;base64,${buffer.toString("base64")}`;
  } catch {
    return null;
  }
}

export default async function OpenGraphImage() {
  const logoSrc = await loadLogoDataUrl();

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "row",
          backgroundColor: "#fffbe6",
          color: "#1f1c18",
          fontFamily: "Georgia, serif",
          position: "relative",
          overflow: "hidden",
        }}
      >
        {/* Garis aksen atas brand */}
        <div
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            height: 12,
            backgroundColor: "#9a1d22",
            display: "flex",
          }}
        />

        {/* Kolom Kiri: Pesan Utama + CTA Konversi */}
        <div
          style={{
            flex: 1,
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            padding: "60px 52px 54px 64px",
          }}
        >
          {/* Eyebrow */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 12,
              alignSelf: "flex-start",
              backgroundColor: "#ffffff",
              border: "2px solid rgba(154, 29, 34, 0.25)",
              borderRadius: 999,
              padding: "10px 22px",
              fontFamily: "sans-serif",
              fontSize: 18,
              fontWeight: 700,
              color: "#9a1d22",
              letterSpacing: "0.04em",
            }}
          >
            <span
              style={{
                width: 10,
                height: 10,
                borderRadius: 999,
                backgroundColor: "#9a1d22",
                display: "flex",
              }}
            />
            <span>ADISKIRANI BAKERY · SPESIAL ROTI GULUNG</span>
          </div>

          {/* Headline & Subcopy */}
          <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
            <div
              style={{
                fontSize: 54,
                fontWeight: 700,
                lineHeight: 1.12,
                color: "#1f1c18",
                display: "flex",
              }}
            >
              Roti Segar &amp; Snack Box untuk Acara Anda
            </div>

            <div
              style={{
                fontFamily: "sans-serif",
                fontSize: 24,
                lineHeight: 1.4,
                color: "#525252",
                display: "flex",
              }}
            >
              Dipanggang segar di Central Kitchen Depok · Pesanan kantor,
              instansi &amp; keluarga hingga 500 box.
            </div>
          </div>

          {/* Tombol CTA Konversi Tinggi + Info Singkat */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 24,
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 12,
                backgroundColor: "#9a1d22",
                color: "#fffbe6",
                fontFamily: "sans-serif",
                fontSize: 24,
                fontWeight: 700,
                padding: "18px 34px",
                borderRadius: 14,
                boxShadow: "0 8px 20px rgba(154, 29, 34, 0.28)",
              }}
            >
              <span>Pesan Snack Box Sekarang</span>
              <span style={{ color: "#e0a03f" }}>→</span>
            </div>

            <div
              style={{
                display: "flex",
                flexDirection: "column",
                fontFamily: "sans-serif",
                fontSize: 18,
                color: "#355d67",
                fontWeight: 700,
              }}
            >
              <span>Lihat Katalog &amp; Harga</span>
              <span style={{ fontSize: 16, color: "#525252", fontWeight: 400 }}>
                Antar kurir mulai 100 box
              </span>
            </div>
          </div>
        </div>

        {/* Kolom Kanan: Panel Brand Maroon + Emblem Resmi AK Bakery */}
        <div
          style={{
            width: 390,
            height: "100%",
            backgroundColor: "#800000",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            padding: "48px 36px",
            gap: 24,
            borderLeft: "6px solid #e0a03f",
          }}
        >
          <div
            style={{
              width: 224,
              height: 224,
              borderRadius: 999,
              backgroundColor: "#fffbe6",
              border: "6px solid #e0a03f",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              padding: 16,
              boxShadow: "0 14px 32px rgba(0, 0, 0, 0.28)",
            }}
          >
            {logoSrc ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={logoSrc}
                alt="Logo AK Bakery"
                width={184}
                height={184}
                style={{ objectFit: "contain" }}
              />
            ) : (
              <div
                style={{
                  fontSize: 72,
                  fontWeight: 700,
                  color: "#9a1d22",
                  display: "flex",
                }}
              >
                AK
              </div>
            )}
          </div>

          <div
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: 8,
              textAlign: "center",
            }}
          >
            <div
              style={{
                fontSize: 32,
                fontWeight: 700,
                color: "#fffbe6",
                letterSpacing: "0.06em",
                display: "flex",
              }}
            >
              AK BAKERY
            </div>
            <div
              style={{
                fontFamily: "sans-serif",
                fontSize: 18,
                fontWeight: 700,
                color: "#1f1c18",
                backgroundColor: "#fff4b3",
                padding: "8px 18px",
                borderRadius: 999,
                display: "flex",
              }}
            >
              Central Kitchen · Depok
            </div>
          </div>
        </div>
      </div>
    ),
    {
      ...size,
    },
  );
}
