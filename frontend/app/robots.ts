import type { MetadataRoute } from "next";
import { env } from "@/lib/env";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/event", "/feedback$"],
        disallow: [
          "/login",
          "/lupa-kata-sandi",
          "/reset-kata-sandi",
          "/spg",
          "/admin",
          "/superadmin",
          "/feedback/",
        ],
      },
    ],
    sitemap: `${env.siteUrl}/sitemap.xml`,
    host: env.siteUrl,
  };
}
