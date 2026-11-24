import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  devIndicators: false,
  // Next.js в режиме dev отдаёт свои скрипты только для localhost.
  // Разрешаем заходить на dev-сервер по адресу в домашней сети и через Tailscale.
  // На production-сборку (npm run build && npm start) это не влияет.
  allowedDevOrigins: [
    "192.168.*.*", // домашняя сеть
    "10.*.*.*",
    "100.*.*.*", // Tailscale IP
    "**.ts.net", // Tailscale MagicDNS
  ],
};

export default nextConfig;
