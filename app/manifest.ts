import type { MetadataRoute } from "next";
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "LOSERS GYM", short_name: "LOSERS GYM", start_url: "/", display: "standalone", lang: "de",
    background_color: "#f6fafd", theme_color: "#f6fafd",
    icons: [{ src: "/icon-192.png", sizes: "192x192", type: "image/png" }, { src: "/icon-512.png", sizes: "512x512", type: "image/png" }],
  };
}
