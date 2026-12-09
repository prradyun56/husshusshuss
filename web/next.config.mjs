const backend = process.env.BACKEND_URL || "http://localhost:8080";

export default {
  reactStrictMode: true,
  output: "standalone",
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${backend}/api/:path*` }];
  },
};
