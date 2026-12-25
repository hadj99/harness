import type { NextConfig } from "next";

// STATIC_EXPORT=1 builds the offline client bundle that ships inside the Android APK.
// The regular build keeps the COOP/COEP headers that the on-device engine needs.
const staticConfig: NextConfig = {
  output: "export",
  images: { unoptimized: true },
};

const serverConfig: NextConfig = {
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          // Cross-origin isolation lets the on-device engine use several CPU threads.
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          { key: "Cross-Origin-Embedder-Policy", value: "credentialless" },
        ],
      },
    ];
  },
};

export default process.env.STATIC_EXPORT ? staticConfig : serverConfig;
