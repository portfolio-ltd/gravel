import type { NextConfig } from "next"

const nextConfig: NextConfig = {
  // Plain static files in out/: the desktop app's local API serves them (apps/api/web_static.py)
  output: "export",
  images: { unoptimized: true },
  experimental: {
    typedRoutes: false,
  },
}

export default nextConfig
