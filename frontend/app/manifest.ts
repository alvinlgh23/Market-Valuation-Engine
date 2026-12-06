import type { MetadataRoute } from "next";

// Colours match --research-bg in globals.css.
const BACKGROUND = "#08090A";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "CHAINSTOX",
    short_name: "CHAINSTOX",
    description: "Research terminal and explorable company economics reports",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: BACKGROUND,
    theme_color: BACKGROUND,
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" }
    ]
  };
}
