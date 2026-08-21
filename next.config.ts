import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Il pallino di Next in basso a sinistra coprirebbe la barra di navigazione
  // sul telefono. Gli errori di compilazione restano comunque visibili.
  devIndicators: false,
};

export default nextConfig;
