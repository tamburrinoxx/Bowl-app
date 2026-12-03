import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The pre-push check builds into its own folder (NEXT_DIST_DIR) so it
  // doesn't overwrite the files a running `next dev` is serving from .next.
  distDir: process.env.NEXT_DIST_DIR || ".next",
};

export default nextConfig;
