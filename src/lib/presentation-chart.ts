import { z } from "zod";

const label = z.string().max(4000);
const labels = z.array(label).max(256);
const value = z.number().finite();
const color = z.string().regex(/^#?[0-9a-f]{6}$/i);

const overviewPanel = z.object({
  key: z.enum(["production", "revenue", "headcount", "productivity"]),
  title: label, shortTitle: label, unit: label, color,
  points: z.array(z.object({
    year: label, fiscalYear: value, value: value.nullable(), formattedValue: label,
    isTargetSimulation: z.boolean(), isForecast: z.boolean(),
    yoyDelta: value.nullable(), yoyDeltaFormatted: label.nullable(),
    yoyPct: value.nullable(), yoyPctFormatted: label.nullable(),
  })).min(1).max(256),
  forecastCalculation: z.object({
    baseYear: value, forecastYear: value, baseValue: value, baseFormatted: label,
    changePct: value, changePctFormatted: label, deltaValue: value, deltaFormatted: label,
    exactForecastValue: value, forecastValue: value, forecastFormatted: label, formulaText: label,
    direction: z.enum(["up", "down", "flat"]), isDerivedFromRevenueAndHc: z.boolean().optional(),
  }).optional(),
  crossCheckNote: label.optional(), unitUnavailableNote: label.optional(),
});

// Only chart kinds with a native, headless PowerPoint renderer can be attached to a deck.
const base = z.object({
  id: label, title: label, subtitle: label, unit: label, yAxisLabel: label,
  takeaway: label.optional(), xAxisLabels: labels,
  targetSimulationFlags: z.array(z.boolean()).max(256).optional(),
  series: z.array(z.object({
    key: label, name: label, type: z.enum(["bar", "line"]), unit: label, color,
    values: z.array(value.nullable()).max(256),
  })).max(64),
  provenance: z.object({
    businessUnits: labels, industries: labels, period: label, unit: label, source: label,
    denominator: label, datasetStatus: label, hasTargetSimulation: z.boolean(), caveats: labels,
  }),
  notes: labels,
  tableRows: z.array(z.object({ label }).catchall(z.union([label, value, z.null()]))).max(256),
  tableColumns: z.array(z.object({ key: label, label })).max(256),
});

export const presentationChartSchema = z.union([
  base.extend({
    kind: z.literal("business_overview_slide"),
    businessOverview: z.object({
      slideTitle: label, scopeLabel: label, industryLabel: label,
      includedBusinessUnits: z.array(z.object({
        buCode: label, displayName: label, industry: label, businessTargetUnit: label.nullable(),
      })).max(256),
      historicalYears: z.array(value).max(256), forecastYear: value.optional(),
      panels: z.array(overviewPanel).length(4),
      consistencyCheckNote: label.optional(),
    }),
  }).refine(spec => spec.businessOverview.panels.some(panel => panel.points.some(p => p.value !== null)),
    "The overview must contain chartable data."),
  base.extend({ kind: z.enum(["line", "column", "bar"]) }).refine(
    spec => spec.series.some(series => series.values.some(v => v !== null)) &&
      spec.series.every(series => series.values.length === spec.xAxisLabels.length),
    "Chart series must match the category labels and contain chartable data."
  ),
]);
