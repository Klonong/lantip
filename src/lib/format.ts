/**
 * Deterministic Indonesian business number & currency formatters for LANTIP SWP.
 * Guarantees exact precision matching Slide 2 & SWP Metric Guide (e.g., "Rp33,74 miliar", "Rp27,6 triliun").
 */

const idIntFormatter = new Intl.NumberFormat("id-ID", {
  maximumFractionDigits: 0,
});

const idDecimal2Formatter = new Intl.NumberFormat("id-ID", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const idDecimal1Formatter = new Intl.NumberFormat("id-ID", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 2,
});

export function computeProductivityMiliar(
  revenueIdr: number | null,
  headcount: number | null
): number | null {
  // Rule 1: If either revenue or HC is missing or HC = 0, do not invent values.
  if (revenueIdr === null || headcount === null || !Number.isFinite(revenueIdr) || !Number.isFinite(headcount) || headcount <= 0) {
    return null;
  }
  return revenueIdr / headcount / 1_000_000_000;
}

export function formatHeadcount(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "Data tidak tersedia";
  return `${idIntFormatter.format(Math.round(value))} HC`;
}

export function formatIntegerId(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "-";
  return idIntFormatter.format(Math.round(value));
}

export function formatProductivityMiliar(value: number | null, includeUnit = true): string {
  if (value === null || !Number.isFinite(value)) return "Data tidak lengkap";
  const formatted = idDecimal2Formatter.format(value);
  return includeUnit ? `Rp${formatted} miliar/HC` : `Rp${formatted}`;
}

export function formatRevenueIdr(valueIdr: number | null): string {
  if (valueIdr === null || !Number.isFinite(valueIdr)) return "Data tidak tersedia";
  const absVal = Math.abs(valueIdr);
  if (absVal >= 1_000_000_000_000) {
    const triliun = valueIdr / 1_000_000_000_000;
    const rounded1 = Math.round(triliun * 10) / 10;
    const isExactOneDecimal = Math.abs(triliun - rounded1) < 0.005;
    return `Rp${isExactOneDecimal ? idDecimal1Formatter.format(rounded1) : idDecimal2Formatter.format(triliun)} triliun`;
  }
  if (absVal >= 1_000_000_000) {
    const miliar = valueIdr / 1_000_000_000;
    const isInt = Math.abs(miliar - Math.round(miliar)) < 0.005;
    return `Rp${isInt ? idIntFormatter.format(Math.round(miliar)) : idDecimal2Formatter.format(miliar)} miliar`;
  }
  return `Rp${idIntFormatter.format(valueIdr)}`;
}

export function formatRevenueTriliunShort(valueIdr: number | null): string {
  if (valueIdr === null || !Number.isFinite(valueIdr)) return "-";
  const triliun = valueIdr / 1_000_000_000_000;
  return `Rp${idDecimal2Formatter.format(triliun)} T`;
}

export function formatPercentChange(fromVal: number | null, toVal: number | null): string | null {
  if (fromVal === null || toVal === null || fromVal === 0) return null;
  const pct = ((toVal - fromVal) / Math.abs(fromVal)) * 100;
  const sign = pct > 0 ? "+" : "";
  return `${sign}${idDecimal1Formatter.format(pct)}%`;
}

export function roundTo(value: number | null, decimals = 2): number | null {
  if (value === null || !Number.isFinite(value)) return null;
  const factor = Math.pow(10, decimals);
  return Math.round(value * factor) / factor;
}

export function formatDatasetStatusBadge(hasTargetSimulation: boolean, statuses: string[]): string {
  const unique = Array.from(new Set(statuses));
  const isDummy = unique.some((s) => s.toUpperCase() === "DUMMY");
  if (isDummy && hasTargetSimulation) {
    return "DATA DUMMY (FY2026 simulasi target)";
  }
  if (isDummy) {
    return "DATA DUMMY / SINTETIS";
  }
  if (hasTargetSimulation) {
    return "ACTUAL + FY2026 TARGET SIMULATION";
  }
  return unique.join(", ") || "ACTUAL";
}
