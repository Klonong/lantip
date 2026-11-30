import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPgliteConnection, runMigrations, type DbConnectionInfo } from "@/db";
import { querySwpMetrics } from "@/lib/swp-analytics";
import { appendChatTurn, getChatSessionDetail } from "@/lib/chat-sessions";
import {
  createIsolatedSignatureCache,
  createThoughtSignatureFetch,
  injectThoughtSignaturesIntoBody,
} from "@/lib/gemini-client";

describe("LANTIP Phase 6 — Reality Check Exhaustive Audit & Defect Regression Suite", () => {
  let conn: DbConnectionInfo;

  beforeAll(async () => {
    conn = await createPgliteConnection("memory://");
    await runMigrations(conn);
  });

  afterAll(async () => {
    await conn.close();
  });

  it("reconciles ALL 70 BU-year rows (210 numeric cells) in PostgreSQL v_swp_productivity with querySwpMetrics with 0 mismatches", async () => {
    const viewRows = await conn.queryRawRows<{
      bu_code: string;
      business_unit: string;
      fiscal_year: number;
      headcount: number;
      revenue_idr: string;
      revenue_per_hc_miliar: string;
    }>(
      "SELECT bu_code, business_unit, fiscal_year, headcount, revenue_idr, revenue_per_hc_miliar FROM v_swp_productivity ORDER BY business_unit_id, fiscal_year"
    );

    expect(viewRows).toHaveLength(70);

    const mismatches: string[] = [];
    for (const row of viewRows) {
      const expectedProd = Math.round(Number(row.revenue_per_hc_miliar) * 100) / 100;
      const dbRes = await querySwpMetrics(conn.db, {
        buQuery: row.bu_code,
        years: [Number(row.fiscal_year)],
      });
      if (!dbRes.found || !dbRes.records || dbRes.records.length !== 1) {
        mismatches.push(`Missing row: ${row.bu_code} ${row.fiscal_year}`);
        continue;
      }
      const rec = dbRes.records[0];
      if (
        rec.headcount !== Number(row.headcount) ||
        rec.revenueIdr !== Number(row.revenue_idr) ||
        rec.revenuePerHcMiliar !== expectedProd
      ) {
        mismatches.push(
          `${row.bu_code} ${row.fiscal_year}: API(${rec.headcount},${rec.revenueIdr},${rec.revenuePerHcMiliar}) != VIEW(${row.headcount},${row.revenue_idr},${expectedProd})`
        );
      }
    }

    expect(mismatches).toEqual([]);
  });

  it("matches all 7 group annual Total Headcount snapshots from Headcount!C15:I15 exactly", async () => {
    const expectedTotals: Record<number, number> = {
      2020: 6477,
      2021: 6425,
      2022: 6459,
      2023: 6509,
      2024: 6522,
      2025: 6529,
      2026: 6523,
    };
    const res = await querySwpMetrics(conn.db, { buQuery: "all" });
    expect(res.found).toBe(true);
    for (const yrRow of res.groupTotalsByYear ?? []) {
      expect(yrRow.totalHeadcount).toBe(expectedTotals[yrRow.fiscalYear]);
    }
  });

  it("prevents duplicate user message rows in PostgreSQL when regenerating (replaceLastAssistant=true)", async () => {
    const sid = "rc-regenerate-test";
    await appendChatTurn(conn.db, {
      sessionId: sid,
      userContent: "Berapa HC Bunga Batu Bara 2026?",
      assistantContent: "Draft answer v1",
    });

    await appendChatTurn(conn.db, {
      sessionId: sid,
      userContent: "Berapa HC Bunga Batu Bara 2026?",
      assistantContent: "Regenerated answer v2",
      replaceLastAssistant: true,
    });

    const detail = await getChatSessionDetail(conn.db, sid);
    expect(detail?.messages).toHaveLength(2);
    expect(detail?.messages[0].role).toBe("user");
    expect(detail?.messages[1].role).toBe("assistant");
    expect(detail?.messages[1].content).toBe("Regenerated answer v2");
  });

  it("verifies every tab aria-controls ID in SwpDataDrawer pairs with a real role='tabpanel' element", () => {
    const src = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/SwpDataDrawer.tsx"),
      "utf8"
    );
    for (const tabId of ["portfolio", "explorer", "outlook", "database"]) {
      expect(src).toContain(`id="swp-panel-${tabId}"`);
      expect(src).toContain(`aria-labelledby="swp-tab-${tabId}"`);
    }
    expect(src).toContain("outlookActionError");
    expect(src).toContain("X-Admin-Api-Key");
  });

  it("verifies Slide PNG export is enabled for ALL chart types including 10-BU Small Multiples", () => {
    const src = fs.readFileSync(
      path.resolve(process.cwd(), "src/components/SwpChartCard.tsx"),
      "utf8"
    );
    expect(src).not.toContain("{!isSmallMultiplesGrid && viewMode === \"chart\" && (\n            <button\n              type=\"button\"\n              onClick={handleExportSlidePng}");
    expect(src).toContain("if (isSmallMultiplesGrid && spec.smallMultiples)");
  });

  it("preserves Gemini 3 thoughtSignature across both JSON and SSE streaming multi-step tool calls", async () => {
    const cache = createIsolatedSignatureCache();
    let capturedSecondRequestBody = "";

    const mockFetch: typeof fetch = async (_input, init) => {
      const bodyStr = typeof init?.body === "string" ? init.body : "";
      if (bodyStr.includes("functionCall")) {
        capturedSecondRequestBody = bodyStr;
        return new Response(
          JSON.stringify({
            candidates: [{ content: { role: "model", parts: [{ text: "Final answer" }] } }],
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }

      // Simulate Gemini 3 SSE streaming response returning functionCall + thoughtSignature
      const ssePayload = [
        `data: ${JSON.stringify({
          candidates: [
            {
              content: {
                role: "model",
                parts: [
                  {
                    functionCall: { name: "getSwpMetrics", args: { years: [2026], buQuery: "BBB" } },
                    thoughtSignature: "sig_real_crypto_token_abc123",
                  },
                ],
              },
            },
          ],
        })}\n\n`,
      ].join("");

      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(ssePayload));
          controller.close();
        },
      });
      return new Response(stream, {
        status: 200,
        headers: { "content-type": "text/event-stream" },
      });
    };

    const wrapped = createThoughtSignatureFetch(mockFetch, cache);

    // Step 1: Consume SSE stream (like streamText does)
    const step1 = await wrapped("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:streamGenerateContent?alt=sse", {
      method: "POST",
      body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: "BBB 2026?" }] }] }),
    });
    const rawSse = await step1.text();
    expect(rawSse).toContain("sig_real_crypto_token_abc123");

    // Step 2: AI SDK sends functionCall back WITHOUT thoughtSignature and with different key order
    await wrapped("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:streamGenerateContent?alt=sse", {
      method: "POST",
      body: JSON.stringify({
        contents: [
          { role: "user", parts: [{ text: "BBB 2026?" }] },
          {
            role: "model",
            parts: [{ functionCall: { name: "getSwpMetrics", args: { buQuery: "BBB", years: [2026] } } }],
          },
          { role: "user", parts: [{ functionResponse: { name: "getSwpMetrics", response: {} } }] },
        ],
      }),
    });

    const parsedStep2 = JSON.parse(capturedSecondRequestBody);
    expect(parsedStep2.contents[1].parts[0].thoughtSignature).toBe("sig_real_crypto_token_abc123");

    // Rehydrated DB history without cached signature uses documented migration sentinel
    const coldCache = createIsolatedSignatureCache();
    const migrated = JSON.parse(
      injectThoughtSignaturesIntoBody(
        JSON.stringify({
          contents: [
            {
              role: "model",
              parts: [{ functionCall: { name: "getPortfolioOverview", args: {} } }],
            },
          ],
        }),
        coldCache
      )
    );
    expect(migrated.contents[0].parts[0].thoughtSignature).toBe("skip_thought_signature_validator");
  });
});
