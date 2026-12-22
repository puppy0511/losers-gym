import type { NextConfig } from "next";

const config: NextConfig = {
  // Eigener Ordner für die Demo, damit sie neben der echten App laufen kann.
  distDir: process.env.NEXT_DIST || ".next",
  serverExternalPackages: ["@electric-sql/pglite"],
  experimental: { serverActions: { bodySizeLimit: "4mb" } },
  // Damit Handys im selben WLAN auch den Entwicklungsserver nutzen können.
  allowedDevOrigins: ["192.168.*.*", "10.*.*.*", "*.local"],
};
export default config;
