import type { MetadataRoute } from "next";

/** Permette di aggiungere l'app alla schermata Home del telefono. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Finanze",
    short_name: "Finanze",
    description: "Spese, entrate e investimenti in un unico posto.",
    lang: "it",
    start_url: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#f4f5f8",
    theme_color: "#4f46e5",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
