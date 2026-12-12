import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      // Parameter/variabel berawalan _ sengaja tidak dipakai (mis. prevState server action, buang field lewat destructuring).
      "@typescript-eslint/no-unused-vars": ["warn", { argsIgnorePattern: "^_", varsIgnorePattern: "^_", ignoreRestSiblings: true }],
    },
  },
  {
    // page/layout di sini semuanya Server Component async: dirender sekali per request, jadi Date.now() saat render aman.
    // Kalau sebuah page diubah jadi 'use client', pindahkan Date.now() ke effect/handler.
    files: ["src/app/**/page.tsx", "src/app/**/layout.tsx"],
    rules: { "react-hooks/purity": "off" },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Snapshot lama, bukan source (lihat CLAUDE.md).
    "backup/**",
    // Edge Function Deno: di luar app Next, sudah di-exclude juga di tsconfig.
    "supabase/**",
  ]),
]);

export default eslintConfig;
