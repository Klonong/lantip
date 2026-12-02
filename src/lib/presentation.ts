import { z } from "zod";
import { presentationChartSchema } from "./presentation-chart";

export const MAX_PRESENTATION_SLIDES = 40;

const slideSchema = z.object({
  title: z.string().trim().min(1).max(160),
  body: z.array(z.string().trim().min(1).max(240)).max(6)
    .describe("Up to six concise paragraphs or bullet points. Use an empty array for a title-only slide."),
});

export const presentationSchema = z.object({
  slides: z.array(slideSchema.extend({ chart: presentationChartSchema.optional() })).min(1).max(MAX_PRESENTATION_SLIDES),
});

export type Presentation = z.infer<typeof presentationSchema>;

export const presentationPlanSchema = z.object({
  slides: z.array(slideSchema.extend({
    chartId: z.string().trim().min(1).optional()
      .describe("For a chart slide, copy chart.id from a chart tool result in this request. Put the grounded Next Insight and Recommendation / Takeaways in body when applicable."),
  })).min(1).max(MAX_PRESENTATION_SLIDES)
    .describe("One entry per slide, in presentation order, including the cover if requested."),
});

const englishUnits = "zero one two three four five six seven eight nine".split(" ");
const indonesianUnits = "nol satu dua tiga empat lima enam tujuh delapan sembilan".split(" ");
const englishTeens = "ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const englishTens = "twenty thirty forty fifty sixty seventy eighty ninety".split(" ");
const numberWords = new Map<string, number>();
for (let n = 0; n < 100; n++) {
  const units = n % 10;
  const tens = Math.floor(n / 10);
  const english = n < 10 ? englishUnits[n] : n < 20 ? englishTeens[n - 10]
    : [englishTens[tens - 2], units ? englishUnits[units] : ""].filter(Boolean).join(" ");
  const indonesian = n < 10 ? indonesianUnits[n] : n === 10 ? "sepuluh" : n === 11 ? "sebelas"
    : n < 20 ? indonesianUnits[units] + " belas"
    : [indonesianUnits[tens], "puluh", units ? indonesianUnits[units] : ""].filter(Boolean).join(" ");
  numberWords.set(english, n);
  numberWords.set(indonesian, n);
}
const numberPattern = "(?:\\d+|" + [...numberWords.keys()].sort((a, b) => b.length - a.length).join("|") + ")";
const unitsPattern = "(?:slides?|halaman|pages?)";
const rangeSeparator = "(?:[-–—/]|to|through|sampai|hingga|s\\.?d\\.?|or|atau|and|dan)";
const countBeforeUnit = new RegExp(`\\b(?:(?<rangeStart>${numberPattern})\\s*${rangeSeparator}\\s*)?(?<total>${numberPattern})\\s*[-–]?\\s*${unitsPattern}\\b`, "g");
const countAfterTotal = new RegExp(`\\b(?:total|jumlah)\\s+${unitsPattern}\\s*[:=]?\\s*(?<total>${numberPattern})\\b`, "g");
const endsInRange = new RegExp(`^\\s*${rangeSeparator}\\s*${numberPattern}\\b`);

export function getRequestedSlideCount(prompt: string): number | undefined {
  const text = prompt.toLowerCase().replace(/\s+/g, " ")
    .replace(/\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)-(?=one|two|three|four|five|six|seven|eight|nine)/g, "$1 ");
  const totals = new Set<number>();
  for (const pattern of [countBeforeUnit, countAfterTotal]) {
    for (const match of text.matchAll(pattern)) {
      const before = text.slice(0, match.index);
      const after = text.slice(match.index + match[0].length);
      // A range, upper/lower bound or ordinal does not specify a final length.
      if (match.groups?.rangeStart || (pattern === countAfterTotal && endsInRange.test(after))) continue;
      if (/\b(?:up to|at (?:most|least)|more than|less than|about|around|maximum|minimum|max|min|maksimal|minimal|sekitar|kira-kira|paling (?:banyak|sedikit)|kurang lebih|ke)\s*[-:]?\s*$/.test(before)) continue;
      const countText = match.groups!.total;
      const total = numberWords.get(countText) ?? Number(countText);
      if (Number.isSafeInteger(total)) totals.add(total);
    }
  }
  return totals.size === 1 ? totals.values().next().value : undefined;
}

export const getRequestedPptSlideCount = getRequestedSlideCount;
