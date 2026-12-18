import type { NextConfig } from "next";

const config: NextConfig = {
  // profile claim screenshots are up to 5 MB
  experimental: { serverActions: { bodySizeLimit: "6mb" } },
};

export default config;
