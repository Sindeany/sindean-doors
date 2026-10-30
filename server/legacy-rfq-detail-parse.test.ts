/**
 * Renders the preserved AdminRFQDetail component.
 * Vitest's default JSX transform does not inject the automatic React runtime,
 * so this bundles the real page with that runtime into a gitignored cache file.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import esbuild from "esbuild";
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  data: null as unknown,
}));

const trpcStub = {
  rfq: {
    getById: {
      useQuery: () => ({ data: state.data, refetch: () => undefined, isLoading: false }),
    },
    sendInvitations: { useMutation: () => ({ mutate: () => undefined, isPending: false }) },
    evaluateWithAI: { useMutation: () => ({ mutate: () => undefined, isPending: false }) },
    award: { useMutation: () => ({ mutate: () => undefined, isPending: false }) },
  },
  suppliers: {
    list: { useQuery: () => ({ data: [] }) },
  },
};

const pageModule = await (async () => {
  const outdir = path.resolve("node_modules/.cache/legacy-rfq-parse");
  mkdirSync(outdir, { recursive: true });
  const outfile = path.join(outdir, "page.cjs");
  await esbuild.build({
    absWorkingDir: process.cwd(),
    entryPoints: ["client/src/pages/admin/AdminRFQDetail.tsx"],
    bundle: true,
    format: "cjs",
    platform: "node",
    jsx: "automatic",
    outfile,
    external: ["react", "react-dom", "react/jsx-runtime", "react/jsx-dev-runtime"],
    alias: {
      "@": path.resolve("client/src"),
    },
    plugins: [
      {
        name: "legacy-rfq-test-stubs",
        setup(build) {
          build.onResolve({ filter: /(?:^@\/lib\/trpc$|lib[\\/]trpc\.ts$)/ }, () => ({
            path: "trpc",
            namespace: "legacy-rfq-stub",
          }));
          build.onResolve({ filter: /(?:^@\/components\/RFQComments$|RFQComments\.tsx$)/ }, () => ({
            path: "comments",
            namespace: "legacy-rfq-stub",
          }));
          build.onLoad({ filter: /.*/, namespace: "legacy-rfq-stub" }, (args) => {
            if (args.path === "trpc") {
              return {
                contents: "export const trpc = globalThis.__legacyRfqTrpc;",
                loader: "js",
              };
            }
            return {
              contents: "export default function RFQComments() { return null; }",
              loader: "js",
            };
          });
        },
      },
    ],
  });
  (globalThis as typeof globalThis & { __legacyRfqTrpc: typeof trpcStub }).__legacyRfqTrpc = trpcStub;
  const require = createRequire(import.meta.url);
  return require(outfile) as {
    default: (props: { rfqId: number; onBack: () => void }) => ReturnType<typeof createElement>;
  };
})();

const AdminRFQDetail = pageModule.default;

function renderWith(detail: { items: unknown; quotes?: unknown; aiEvaluation?: unknown }) {
  state.data = {
    rfq: {
      id: 1,
      rfqNumber: "RFQ-1",
      title: "طلب اختبار",
      status: "published",
      submissionDeadline: Date.UTC(2026, 0, 15),
      items: detail.items,
      aiEvaluation: detail.aiEvaluation ?? null,
    },
    invitations: [],
    quotes: "quotes" in detail ? detail.quotes : [],
    suppliers: [{ id: 4, companyName: "مورد الاختبار" }],
  };
  return renderToStaticMarkup(createElement(AdminRFQDetail, { rfqId: 1, onBack() {} }));
}

const quote = {
  id: 9,
  supplierId: 4,
  status: "submitted",
  totalPrice: 1250,
  deliveryDays: 10,
  aiScore: null,
  aiRecommendation: null,
};

beforeEach(() => {
  state.data = null;
});

describe("AdminRFQDetail JSON parsing", () => {
  it("renders an existing items array", () => {
    const html = renderWith({
      items: [{ name: "لوح ظاهر", qty: 2, unit: "لوح" }],
      quotes: [{ ...quote, lineItems: [{ itemIndex: 0, totalPrice: 1250 }], aiScoreBreakdown: { price: 91 } }],
    });
    expect(html).toContain("لوح ظاهر");
    expect(html).toContain("طلب اختبار");
  });

  it("parses a JSON-encoded items array", () => {
    const html = renderWith({
      items: JSON.stringify([{ name: "لوح من النص", qty: 1, unit: "لوح" }]),
      quotes: [{
        ...quote,
        lineItems: JSON.stringify([{ itemIndex: 0, totalPrice: 1250 }]),
        aiScoreBreakdown: JSON.stringify({ price: 80, delivery: 70 }),
      }],
    });
    expect(html).toContain("لوح من النص");
  });

  it("renders when item JSON is malformed or not an array", () => {
    const malformed = renderWith({
      items: "{not-json",
      quotes: [{ ...quote, lineItems: "{not-json", aiScoreBreakdown: "{not-json" }],
    });
    expect(malformed).toContain("طلب اختبار");
    expect(malformed).not.toContain("not-json");

    const objectItems = renderWith({
      items: { name: "كائن ليس مصفوفة" },
      quotes: [{
        ...quote,
        lineItems: { itemIndex: 0, totalPrice: 10 },
        aiScoreBreakdown: null,
      }],
    });
    expect(objectItems).toContain("طلب اختبار");
    expect(objectItems).not.toContain("كائن ليس مصفوفة");
  });

  it("does not show a parsed aiEvaluation summary on the initial overview", () => {
    const html = renderWith({
      items: [],
      aiEvaluation: JSON.stringify({ summary: "خلاصة-فريدة", winner: { quoteId: 9, reason: "سبب" } }),
      quotes: [{ ...quote, lineItems: [], aiScoreBreakdown: { price: 70 } }],
    });
    expect(html).toContain("طلب اختبار");
    expect(html).not.toContain("خلاصة-فريدة");
  });

  it("still throws when the quotes collection itself is not an array", () => {
    expect(() => renderWith({ items: [], quotes: "[]" })).toThrow(TypeError);
    expect(() => renderWith({ items: [], quotes: null })).toThrow(TypeError);
  });
});
