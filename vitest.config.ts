// Unit tests for the dev app. The app pipeline runs them on every pull request
// and on every merge into main (npm test).
import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  esbuild: { jsx: "automatic" },
  test: {
    environment: "node",
    include: ["tests/**/*.test.{ts,tsx}"],
    coverage: {
      provider: "v8",
      include: [
        "src/app/api/auth/signup/route.ts",
        "src/lib/auth.ts",
        "src/lib/auth.config.ts",
        "src/lib/users.ts",
        "src/lib/height.ts",
        "src/app/api/avatar-photos/route.ts",
        "src/app/api/avatar-model/route.ts",
        "src/lib/avatar-model.ts",
        "src/lib/fit.ts",
        "src/lib/measurements.ts",
        "src/lib/mannequin.ts",
        "src/lib/garment.ts",
        "src/lib/garment-chart.ts",
        "src/lib/human/asset.ts",
        "src/lib/human/shape.ts",
        "src/lib/human/clothes.ts",
        "src/lib/human/photos.ts",
        "src/lib/replicas.ts",
        "src/app/api/measurements/route.ts",
        "src/lib/build-info.ts",
        "src/app/api/health/route.ts",
        "src/proxy.ts",
        "src/app/api/tryon/[...path]/route.ts",
        "src/app/api/account/route.ts",
        "src/app/api/avatar-photos/[slot]/route.ts",
        "src/lib/tryon.ts",
        "src/app/create-avatar/page.tsx",
        "src/components/landing/HelloWorldBanner.tsx",
      ],
      reporter: ["text", "html", "json-summary"],
      reportsDirectory: "coverage",
    },
  },
});
