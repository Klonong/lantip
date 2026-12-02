import { buildBenchmarkExportChartSpec } from "./chart-specs";
import type { Presentation } from "./presentation";
import { getRequestedSlideCount } from "./presentation";
import { presentationChartSchema } from "./presentation-chart";
import type { CompetitorBenchmarkSpec, IndustryOutlookSpec, SwpChartSpec } from "./types";

interface ReplyContent {
  content: string;
  question?: string;
  presentation?: Presentation;
  charts: SwpChartSpec[];
  benchmarks: CompetitorBenchmarkSpec[];
  outlooks: IndustryOutlookSpec[];
  governanceAlerts: string[];
}

function table(headers: string[], rows: Array<Array<string | number | null | undefined>>) {
  if (!headers.length || !rows.length) return "";
  const row = (cells: Array<string | number | null | undefined>) =>
    "| " + cells.map(cell => String(cell ?? "–").replace(/\|/g, "\\|").replace(/\r?\n/g, " ")).join(" | ") + " |";
  return [row(headers), row(headers.map(() => "---")), ...rows.map(row)].join("\n");
}

function section(lines: Array<string | undefined | null>) {
  return lines.filter(Boolean).join("\n\n");
}

function chartDetails(chart: SwpChartSpec) {
  const { provenance, tableRows, tableColumns } = chart;
  return section([
    `## ${chart.title}`, chart.subtitle, chart.takeaway,
    table(tableColumns.map(c => c.label), tableRows.map(row => tableColumns.map(c => row[c.key]))),
    [provenance.period, chart.unit, provenance.source, provenance.datasetStatus, provenance.denominator].join(" · "),
    ...new Set([...chart.notes, ...provenance.caveats]),
  ]);
}

function benchmarkDetails(spec: CompetitorBenchmarkSpec) {
  const stats = spec.peerStats;
  const metrics = [
    ["Revenue (Rp triliun)", stats.medianRevenueTriliun, stats.targetRanks.revenue, stats.targetVsMedianPct.revenue],
    [`Production (${spec.productionUnit ?? "unit"})`, stats.medianProductionValue, stats.targetRanks.production, stats.targetVsMedianPct.production],
    ["Headcount (HC)", stats.medianHeadcount, stats.targetRanks.headcount, stats.targetVsMedianPct.headcount],
    ["Revenue/HC (Rp miliar)", stats.medianRevenuePerHcMiliar, stats.targetRanks.revenuePerHc, stats.targetVsMedianPct.revenuePerHc],
    [`Production/HC (${spec.productionPerHcUnit ?? "unit/HC"})`, stats.medianProductionPerHcValue, stats.targetRanks.productionPerHc, stats.targetVsMedianPct.productionPerHc],
  ];
  return section([
    `## ${spec.title}`, spec.subtitle,
    table(["Metrik", "Median peer", "Peringkat BU", "Selisih vs median"], metrics),
    table(["Perusahaan", "FY", "Revenue", "Production", "Headcount", "Revenue/HC", "Production/HC", "Sumber"],
      spec.entities.flatMap(entity => entity.history.map(year => [
        `${entity.name} (${entity.code})`, year.fiscalYear, year.revenueFormatted,
        year.productionFormatted, year.headcountFormatted, year.revenuePerHcFormatted,
        year.productionPerHcFormatted, year.sourceName,
      ]))),
    ...spec.keyInsights, spec.targetLatestInternal2026Note,
    ...spec.sources.map(source => [
      `${source.companyName} (${source.ticker}), ${source.yearsCovered}`,
      source.sourceName, source.sourceUrl, source.currencyAndScopeNote,
    ].filter(Boolean).join(" · ")),
    ...spec.governanceNotes,
  ]);
}

function outlookDetails(spec: IndustryOutlookSpec) {
  const drivers = spec.macroDrivers;
  const lens = spec.swpWorkforceLens;
  return section([
    `## Industry-to-Workforce Advisory — ${spec.outlookIndustry}`,
    `Horizon ${spec.requestedHorizon} · ${spec.mode === "VERIFIED_CITED" ? "Verified Sources" : "Scenario Layer"}`,
    spec.sourceLimitationNotice,
    table(["BU", "FY2026* HC", "Δ HC vs 2024", "FY2026* Revenue/HC"], spec.mappedBusinessUnits.map(bu => [
      `${bu.displayName} (${bu.buCode})`, bu.hc2026, bu.hc3YrDelta, bu.productivity2026Formatted,
    ])),
    ...(drivers ? [`Permintaan: ${drivers.demand}`, `Harga / margin: ${drivers.pricingOrCommodity}`,
      `Regulasi: ${drivers.regulation}`, `Teknologi: ${drivers.technology}`, ...drivers.keyRisks] : []),
    `Kapasitas: ${lens.capacity}`, `Fixed vs. variable: ${lens.fixedVsVariable}`,
    `Produktivitas: ${lens.productivityLens}`, ...lens.capabilityRisks,
    ...(spec.scenarios ?? []).map(scenario => section([`### Skenario ${scenario.name}`,
      scenario.macroAssumption, `Workforce: ${scenario.workforceImplication}`, `Capability: ${scenario.capabilityFocus}`])),
    ...spec.citations.map(c => [c.publisher, c.reportTitle, c.publicationDate, c.outlookHorizon, c.sourceUrl].join(" · ")),
    spec.uncertaintyStatement, spec.governanceDisclaimer,
  ]);
}

export async function collectReplyExport(
  reply: ReplyContent,
  previews: ReadonlyMap<string, () => Promise<string | undefined>>,
  benchmarkCharts?: ReadonlyMap<string, SwpChartSpec>,
) {
  const { presentation, content, benchmarks, outlooks } = reply;
  const charts: SwpChartSpec[] = [];
  const visuals: Array<{ title: string; image: string }> = [];
  const markdown = [content, ...reply.governanceAlerts, ...benchmarks.map(benchmarkDetails), ...outlooks.map(outlookDetails)];
  const attached = new Set(presentation?.slides.map(slide => slide.chart?.id));
  const candidates = [
    ...reply.charts,
    ...benchmarks.map(spec => benchmarkCharts?.get(spec.id) ?? buildBenchmarkExportChartSpec(spec)),
  ];
  for (const chart of candidates) {
    if (attached.has(chart.id)) continue;
    attached.add(chart.id);
    const native = presentationChartSchema.safeParse(chart);
    if (native.success) {
      charts.push(native.data);
    } else {
      markdown.push(chartDetails(chart));
      // The table still carries every value when the lazy chart has yet to mount.
      try {
        const image = await previews.get(chart.id)?.();
        if (image?.startsWith("data:image/png;base64,")) visuals.push({ title: chart.title, image });
      } catch {
        // A browser canvas can become unavailable when the user switches views.
      }
    }
  }
  const heading = content.trimStart().match(/^#{1,2}[ \t]+([^\n]+?)[ \t]*#*(?:\n|$)/)?.[1]?.replace(/\*\*|__/g, "");
  const subject = heading && !/^(next insight|recommendation\s*\/\s*takeaways)$/i.test(heading) ? heading : undefined;
  const title = presentation?.slides[0]?.title || subject || benchmarks[0]?.title || reply.charts[0]?.title ||
    (outlooks[0] && `Industry Outlook — ${outlooks[0].outlookIndustry}`) || reply.question || "Jawaban LANTIP";
  return { title: title.trim().slice(0, 160), markdown: section(markdown), presentation, charts, visuals,
    requestedSlideCount: getRequestedSlideCount(reply.question ?? "") };
}
