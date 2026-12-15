import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // ONNX Runtime Web (used by @imgly/background-removal) benefits from
  // cross-origin isolation so WASM can use multiple threads / SharedArrayBuffer.
  // `credentialless` keeps that isolation while still allowing the model and
  // WASM binaries to be fetched from the imgly CDN on first use.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          { key: "Cross-Origin-Embedder-Policy", value: "credentialless" },
        ],
      },
    ];
  },
};

export default nextConfig;
