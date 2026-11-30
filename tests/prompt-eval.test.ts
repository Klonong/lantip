import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPgliteConnection, runMigrations, type DbConnectionInfo } from "@/db";
import {
  createOrUpdateOutlookSource,
  getIndustryOutlookData,
  listAllOutlookSources,
  seedVerifiedOutlookSources,
  setOutlookSourceStatus,
  validateApprovedSourceUrl,
} from "@/lib/swp-outlook";
import { APPROVED_OUTLOOK_INDUSTRIES } from "@/lib/outlook-seed";
import { loadLantipSystemPrompt, PROMPT_VERSION } from "@/lib/prompt-loader";

describe("LANTIP Phase 3 (P2 Industry Outlook) & Prompt Engineering Regression Suite", () => {
  let conn: DbConnectionInfo;

  beforeAll(async () => {
    conn = await createPgliteConnection("memory://");
    await runMigrations(conn);
    await seedVerifiedOutlookSources(conn.db);
  });

  afterAll(async () => {
    await conn.close();
  });

  describe("1. Prompt Versioning & Behavioral Spec Integrity (/agency-prompt-engineer)", () => {
    it("ships versioned prompt v2.0, preserved v1.0, formal prompt_spec.md, and CHANGELOG.md", () => {
      expect(PROMPT_VERSION).toBe("v2.0");
      expect(fs.existsSync(path.resolve(process.cwd(), "prompts/prompt_spec.md"))).toBe(true);
      expect(fs.existsSync(path.resolve(process.cwd(), "prompts/lantip-system-v1.md"))).toBe(true);
      expect(fs.existsSync(path.resolve(process.cwd(), "prompts/lantip-system-v2.md"))).toBe(true);
      expect(fs.existsSync(path.resolve(process.cwd(), "prompts/CHANGELOG.md"))).toBe(true);

      const v1 = loadLantipSystemPrompt("v1");
      const v2 = loadLantipSystemPrompt("v2");
      expect(v1).toContain("v1.0");
      expect(v2).toContain("v2.0");
    });

    it("enforces all 9 governance rules, all 6 tool contracts, and balanced few-shot examples in v2.0", () => {
      const prompt = loadLantipSystemPrompt("v2");

      // Required tools
      for (const toolName of [
        "getSwpMetrics",
        "generateSwpChart",
        "compareBusinessUnits",
        "getHcWaterfall",
        "getIndustryOutlook",
        "getPortfolioOverview",
      ]) {
        expect(prompt).toContain(toolName);
      }

      // Required governance & P2 constraints
      expect(prompt).toContain("Rule 1");
      expect(prompt).toContain("Rule 2");
      expect(prompt).toContain("Rule 3");
      expect(prompt).toContain("Rule 4");
      expect(prompt).toContain("MOVEMENT_DATA_UNAVAILABLE");
      expect(prompt).toContain("SCENARIO_ONLY_NO_VERIFIED_SOURCE");
      expect(prompt).toContain("Macro-to-Workforce Boundary");
      expect(prompt).toContain("Prompt Injection Resistance");
      expect(prompt).toContain("SWP Sr Expert");
      expect(prompt).toContain("OE Division Head");

      // Balanced few-shot XML blocks (at least 5 covering happy path, edge, and adversarial)
      const openTags = prompt.match(/<example id="\d+">/g) ?? [];
      const closeTags = prompt.match(/<\/example>/g) ?? [];
      expect(openTags.length).toBeGreaterThanOrEqual(5);
      expect(openTags.length).toBe(closeTags.length);
    });
  });

  describe("2. UAT OUTLOOK — 8-Industry Verified Citations & Approved Domain Enforcement", () => {
    it("covers all 8 Slide 5 industries with VERIFIED_APPROVED, dated, HTTPS-cited sources", async () => {
      for (const industry of APPROVED_OUTLOOK_INDUSTRIES) {
        const res = await getIndustryOutlookData(conn.db, { industryQuery: industry });
        expect(res.found).toBe(true);
        expect(res.outlook?.mode).toBe("VERIFIED_CITED");
        expect(res.outlook?.citations.length).toBeGreaterThanOrEqual(1);
        expect(res.outlook?.mappedBusinessUnits.length).toBeGreaterThanOrEqual(1);

        for (const c of res.outlook!.citations) {
          expect(c.publisher.length).toBeGreaterThan(2);
          expect(c.publicationDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
          expect(validateApprovedSourceUrl(c.sourceUrl).valid).toBe(true);
          expect(c.outlookHorizon.length).toBeGreaterThan(3);
          expect(c.uncertaintyNotes.length).toBeGreaterThan(10);
        }

        // Slide 5 suggested follow-up questions generated automatically
        expect(res.suggestedQuestions?.length).toBe(5);
      }
    });

    it("maps Slide 5 query ('mining') to Coal Mining with both Bunga Batu Bara & Gerakan Mineral Resources baselines", async () => {
      const res = await getIndustryOutlookData(conn.db, {
        industryQuery: "mining",
        horizon: "2027–2029",
      });

      expect(res.found).toBe(true);
      expect(res.outlook?.outlookIndustry).toBe("Coal Mining");
      expect(res.outlook?.mappedBusinessUnits.map((b) => b.buCode)).toEqual(["BBB", "GMR"]);
      expect(res.outlook?.citations.map((c) => c.sourceCode)).toContain("IEA_COAL_2025");
      expect(res.outlook?.governanceDisclaimer).toContain("SWP Sr Expert");
    });

    it("resolves Banking vs Insurance distinctly when queried by Business Unit", async () => {
      const bank = await getIndustryOutlookData(conn.db, { buQuery: "Bank Milik Kita" });
      const ins = await getIndustryOutlookData(conn.db, { buQuery: "Asuransi Santosa Mandiri" });

      expect(bank.outlook?.outlookIndustry).toBe("Banking");
      expect(bank.outlook?.mappedBusinessUnits.map((b) => b.buCode)).toEqual(["BMK"]);

      expect(ins.outlook?.outlookIndustry).toBe("Insurance");
      expect(ins.outlook?.mappedBusinessUnits.map((b) => b.buCode)).toEqual(["ASM"]);
    });

    it("rejects unapproved or non-HTTPS source URLs to prevent low-trust/fabricated citations", async () => {
      expect(validateApprovedSourceUrl("http://www.iea.org/reports/coal-2025").valid).toBe(false);
      expect(validateApprovedSourceUrl("https://random-unverified-blog.io/forecast").valid).toBe(false);
      expect(validateApprovedSourceUrl("https://www.imf.org/en/Publications/WEO").valid).toBe(true);
      expect(validateApprovedSourceUrl("https://www.ojk.go.id/id/data-dan-statistik").valid).toBe(true);

      await expect(
        createOrUpdateOutlookSource(conn.db, {
          sourceCode: "BAD_BLOG_TEST",
          outlookIndustry: "Coal Mining",
          publisher: "Random Blog",
          publisherCategory: "INDUSTRY_RESEARCH",
          reportTitle: "Unverified Forecast",
          publicationDate: "2026-11-01",
          sourceUrl: "https://random-unverified-blog.io/forecast",
          outlookHorizon: "2027–2029",
          macroSignals: {
            demand: "n/a",
            pricingOrCommodity: "n/a",
            regulation: "n/a",
            technology: "n/a",
            keyRisks: [],
          },
          workforceImplications: {
            capacity: "n/a",
            fixedVsVariable: "n/a",
            productivityLens: "n/a",
            capabilityRisks: [],
          },
          uncertaintyNotes: "n/a",
        })
      ).rejects.toThrow();
    });

    it("switches honestly to SCENARIO_ONLY_NO_VERIFIED_SOURCE when no active verified source exists (Slide 5 fallback)", async () => {
      // Archive Education's source temporarily
      const updated = await setOutlookSourceStatus(conn.db, "OECD_EAG_2026_EDUCATION", "ARCHIVED");
      expect(updated?.verificationStatus).toBe("ARCHIVED");

      const fallback = await getIndustryOutlookData(conn.db, {
        industryQuery: "Education",
        horizon: "2027–2029",
      });

      expect(fallback.found).toBe(true);
      expect(fallback.outlook?.mode).toBe("SCENARIO_ONLY_NO_VERIFIED_SOURCE");
      expect(fallback.outlook?.citations).toEqual([]);
      expect(fallback.outlook?.sourceLimitationNotice).toContain("Belum terdapat sumber eksternal");
      expect(fallback.outlook?.scenarios?.map((s) => s.name)).toEqual(["Base", "Upside", "Downside"]);

      // Restore verified status
      await setOutlookSourceStatus(conn.db, "OECD_EAG_2026_EDUCATION", "VERIFIED_APPROVED");
      const list = await listAllOutlookSources(conn.db);
      expect(list.sources.every((s) => s.verificationStatus === "VERIFIED_APPROVED")).toBe(true);
    });
  });

  describe("3. Live /api/swp/outlook Route Handler Verification", () => {
    it("serves industry outlook and list endpoints with HTTP 200", async () => {
      process.env.DB_MODE = "pglite";
      process.env.PGLITE_DATA_DIR = "memory://";
      const { GET } = await import("@/app/api/swp/outlook/route");

      const listRes = await GET(new Request("http://localhost/api/swp/outlook"));
      expect(listRes.status).toBe(200);
      const listBody = await listRes.json();
      expect(listBody.industries).toHaveLength(8);
      expect(listBody.sources.length).toBeGreaterThanOrEqual(8);

      const coalRes = await GET(
        new Request("http://localhost/api/swp/outlook?industry=mining&horizon=2027-2029")
      );
      expect(coalRes.status).toBe(200);
      const coalBody = await coalRes.json();
      expect(coalBody.found).toBe(true);
      expect(coalBody.outlook.outlookIndustry).toBe("Coal Mining");
      expect(coalBody.outlook.mode).toBe("VERIFIED_CITED");
    });
  });
});
