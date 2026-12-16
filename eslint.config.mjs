import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

/**
 * Architecture boundaries (PRD §12.3, plan C12), enforced with built-in rules:
 *  - the browser side (app pages, components, lib) never imports server/** or @supabase/*
 *  - @supabase/* only inside server/**
 *  - the service-role client (server/db/admin) only where RLS bypass is intended
 *  - physical direction utilities (ml-/pr-/left-/text-right…) are banned: use
 *    logical ones (ms-/pe-/start-/text-end) so RTL and LTR both work.
 */
const SUPABASE_ONLY_IN_SERVER = {
  group: ["@supabase/*"],
  message: "Supabase is server-only. The browser talks to /api/v1 (ADR-0001).",
};
const NO_SERVER_FROM_CLIENT = {
  group: ["@/server/*", "**/server/*"],
  message: "UI code must not import server/**. Call the API through lib/api-client.",
};
const ADMIN_CLIENT = {
  group: ["@/server/db/admin", "**/db/admin"],
  message: "The service-role client bypasses RLS. Only ingestion, Vault, account, config, rate-limit, idempotency, dev-login and cron code may use it.",
};

const PHYSICAL =
  "(^|\\s|:)-?(ml|mr|pl|pr|left|right|border-l|border-r|rounded-l|rounded-r|rounded-tl|rounded-tr|rounded-bl|rounded-br|scroll-ml|scroll-mr|scroll-pl|scroll-pr)-|(^|\\s|:)text-(left|right)(\\s|$)|(^|\\s|:)(float|clear)-(left|right)";
const physicalRule = [
  "error",
  {
    selector: `Literal[value=/${PHYSICAL}/]`,
    message: "Use logical direction utilities (ms-/me-/ps-/pe-/start-/end-/text-start/text-end) for RTL.",
  },
  {
    selector: `TemplateElement[value.raw=/${PHYSICAL}/]`,
    message: "Use logical direction utilities (ms-/me-/ps-/pe-/start-/end-/text-start/text-end) for RTL.",
  },
];

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    files: ["app/**/*.{ts,tsx}", "components/**/*.{ts,tsx}", "lib/**/*.{ts,tsx}"],
    ignores: ["app/api/**", "app/feed/**"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [SUPABASE_ONLY_IN_SERVER, NO_SERVER_FROM_CLIENT] }],
    },
  },
  {
    files: ["app/api/**/*.ts", "app/feed/**/*.ts", "shared/**/*.ts"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [SUPABASE_ONLY_IN_SERVER, ADMIN_CLIENT] }],
    },
  },
  {
    files: ["server/**/*.ts"],
    ignores: [
      "server/db/**",
      "server/ingest/**",
      "server/integrations/**",
      "server/http/rate-limit.ts",
      "server/http/idempotency.ts",
      "server/auth/dev-login.ts",
      "server/services/account.service.ts",
      "server/services/moodle-status.service.ts", // stores the token in Vault (create_feed / replace_feed_secret)
      "server/services/admin*.service.ts",
      "server/services/config.service.ts",
    ],
    rules: {
      "no-restricted-imports": ["error", { patterns: [ADMIN_CLIENT] }],
    },
  },
  {
    files: ["app/api/cron/**/*.ts", "app/api/webhooks/**/*.ts", "app/api/auth/logout/route.ts", "app/api/v1/me/route.ts"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [SUPABASE_ONLY_IN_SERVER] }],
    },
  },
  {
    files: ["app/**/*.tsx", "components/**/*.tsx"],
    rules: { "no-restricted-syntax": physicalRule },
  },
  globalIgnores([".next/**", ".next-*/**", "out/**", "build/**", "next-env.d.ts", "playwright-report/**", "test-results/**", "supabase/functions/**"]),
]);

export default eslintConfig;
