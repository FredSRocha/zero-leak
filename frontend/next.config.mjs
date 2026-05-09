/** @type {import('next').NextConfig} */
const nextConfig = {
  typescript: {
    ignoreBuildErrors: true,
  },
  images: {
    unoptimized: true,
  },
  allowedDevOrigins: [
    // Ngrok url WITHOUT "HTTPS://" and the "/" at the end
    "902a-2804-14c-9b83-956c-3a47-9395-81aa-580c.ngrok-free.app",
  ],
};

export default nextConfig;
