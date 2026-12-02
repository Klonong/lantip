import { describe, expect, it } from "vitest";
import { buildResponsePages, buildResponsePresentation } from "@/lib/response-presentation";
import { presentationChartSchema } from "@/lib/presentation-chart";
import type { SwpChartSpec } from "@/lib/types";

const chart: SwpChartSpec = {
  id: "hc", kind: "line", title: "Headcount", subtitle: "Mining",
  xAxisLabels: ["2024", "2025"], yAxisLabel: "HC", unit: "HC",
  series: [{ key: "hc", type: "line", name: "HC", unit: "HC", color: "#1245AB", values: [30, 32] }],
  provenance: {
    businessUnits: ["BBB"], industries: ["Mining"], period: "2024–2025", unit: "HC",
    source: "SWP Master", datasetStatus: "DATA DUMMY", denominator: "HC", hasTargetSimulation: false, caveats: [],
  },
  tableRows: [{ label: "2024", hc: 30 }, { label: "2025", hc: 32 }],
  tableColumns: [{ key: "label", label: "Year" }, { key: "hc", label: "HC" }],
  notes: [],
};

describe("Complete response presentation", () => {
  it("packs a 41-slide draft of short sections without dropping or reordering the answer", () => {
    const sections = Array.from({ length: 38 }, (_, index) => [
      `Bagian ${index + 1}`, `Data untuk bagian ${index + 1} tersedia.`, "Lihat hasil validasi.",
    ]);
    sections.push(["Next Insight", "Tinjau pola di seluruh portofolio."],
      ["Recommendation / Takeaways", "Validasi realisasi sebelum membuat proyeksi."]);
    const response = {
      title: "Ringkasan Portofolio",
      markdown: sections.map(([title, ...body]) => `## ${title}\n\n${body.join("\n\n")}`).join("\n\n"),
    };
    expect(buildResponsePresentation(response).slides).toHaveLength(41);
    const pages = buildResponsePages(response);
    expect(pages.length).toBeLessThanOrEqual(15);
    expect(pages[0]).toEqual({ title: response.title, body: [] });
    expect(pages.slice(1).flatMap(page => [page.title, ...page.body.flatMap(paragraph => paragraph.split("\n"))]))
      .toEqual(sections.flat());
  });

  it("keeps explicit counts, charts and final insights on the planned pages", () => {
    const response = {
      presentation: { slides: [
        { title: "Man Power Planning 2027", body: [] },
        { title: "Business Overview", body: [], chart: presentationChartSchema.parse(chart) },
      ] },
      requestedSlideCount: 2,
      markdown: "Periode FY2024–2025.\n\n## Next Insight\nHC naik dari 30 ke 32.\n\n## Recommendation / Takeaways\nTinjau kebutuhan per BU.",
    };
    const pages = buildResponsePages(response);
    expect(pages).toHaveLength(2);
    expect(pages[0].body).toEqual([]);
    expect(pages[1].chart?.id).toBe("hc");
    expect(pages[1].body).toEqual(["Next Insight: HC naik dari 30 ke 32.", "Recommendation / Takeaways: Tinjau kebutuhan per BU."]);
    expect(pages[1].notes).toContain("Periode FY2024–2025.");
  });

  it("reflows an older answer when the original request specifies a count", () => {
    const response = { title: "Kapasitas", markdown: "## Status\nHC 3.4 FTE. Data final.\n\n## Aksi\nTinjau kebutuhan." };
    for (const count of [1, 2, 3, 4]) {
      const pages = buildResponsePages({ ...response, requestedSlideCount: count });
      expect(pages).toHaveLength(count);
      expect(pages.flatMap(page => page.body).join(" ")).toContain("HC 3.4 FTE.");
    }
  });
  it("keeps ordinary answers, list order, table cells, code indentation and citation URLs", () => {
    const markdown = [
      "# Historis HC", "Periode **FY2024–2025**.", "", "## Sumber", "",
      "3. Lihat [Master][swp].", "4. Konfirmasi dengan HR.", "",
      "| BU | 2024 | 2025 |", "| --- | --- | --- |", "| A\\|B | 30 | 32 |", "",
      "```python", "if ready:", "    publish()", "```", "",
      "[swp]: https://example.com/master",
    ].join("\n");
    const { slides } = buildResponsePresentation({ markdown });
    expect(slides[0]).toEqual({ title: "Historis HC", body: [] });
    expect(slides.slice(1).flatMap(slide => slide.body)).toEqual([
      "Periode FY2024–2025.", "3. Lihat Master (https://example.com/master).",
      "4. Konfirmasi dengan HR.", "BU: A|B | 2024: 30 | 2025: 32", "if ready:", "    publish()",
    ]);
    expect(slides.at(-1)?.title).toBe("Sumber");
  });

  it("paginates beyond the fixed model deck limit with no loss or reordering", () => {
    const words = Array.from({ length: 5000 }, (_, i) => `DataPoint${i}`);
    const markdown = "## Lampiran\n" + words.join(" ");
    const { slides } = buildResponsePresentation({ title: "Full answer", markdown });
    expect(slides.length).toBeGreaterThan(40);
    expect(slides.every(slide => slide.body.length <= 6 && slide.body.every(line => line.length <= 210))).toBe(true);
    expect(slides.flatMap(slide => slide.body).join(" ").split(" ")).toEqual(words);
  });

  it("preserves custom slide order, carries notes visibly and includes charts once", () => {
    const presentation = { slides: [
      { title: "Man Power Planning 2027", body: [] },
      { title: "Business Overview", body: ["Data per 2025"], chart: presentationChartSchema.parse(chart) },
    ] };
    const { slides } = buildResponsePresentation({
      title: "User prompt", presentation, charts: [chart],
      markdown: "# Man Power Planning 2027\n## Business Overview\n- Data per 2025\n- Catatan tambahan",
    });
    expect(slides.map(slide => slide.title)).toEqual([
      "Man Power Planning 2027", "Business Overview", "Business Overview", "Business Overview",
    ]);
    expect(slides[1].chart?.id).toBe("hc");
    expect(slides[1].body).toEqual([]);
    expect(slides.flatMap(slide => slide.body)).toEqual(["Data per 2025", "• Catatan tambahan"]);
  });

  it("provides the labeled values and source when no native chart renderer is available", () => {
    const { slides } = buildResponsePresentation({
      markdown: "", charts: [{ ...chart, kind: "portfolio_scatter", notes: ["Catatan data"] }],
    });
    expect(slides[0].title).toBe("Headcount");
    expect(slides.flatMap(slide => slide.body)).toEqual([
      "Mining", "Year: 2024 | HC: 30", "Year: 2025 | HC: 32", "SWP Master | 2024–2025 | DATA DUMMY", "Catatan data",
    ]);
  });

  it("retains the order of a response that introduces an existing slide's conclusion", () => {
    const { slides } = buildResponsePresentation({
      markdown: "New evidence.\n\nPrior conclusion.",
      presentation: { slides: [{ title: "Report", body: [] }, { title: "Finding", body: ["Prior conclusion."] }] },
    });
    expect(slides.at(-1)?.body).toEqual(["New evidence.", "Prior conclusion."]);
  });
});
