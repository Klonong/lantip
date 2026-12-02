import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ChatMessageBubble, type DisplayChatMessage } from "@/components/ChatMessageBubble";
import { collectReplyExport } from "@/lib/reply-export";
import type { SwpChartSpec } from "@/lib/types";

function renderReply(message: DisplayChatMessage, busy = false) {
  return renderToStaticMarkup(createElement(ChatMessageBubble, {
    message, isBusy: busy, isLastMessage: true, onSendPrompt: () => {},
  }));
}

const scatter: SwpChartSpec = {
  id: "portfolio", kind: "portfolio_scatter", title: "Posisi Portofolio", subtitle: "FY2026",
  xAxisLabels: [], yAxisLabel: "Revenue/HC", unit: "Rp miliar/HC", series: [],
  notes: ["Target simulasi."], tableColumns: [{ key: "label", label: "BU" }, { key: "hc", label: "HC" }],
  tableRows: [{ label: "Mining", hc: 1336 }],
  provenance: {
    businessUnits: ["Mining"], industries: ["Mining"], period: "FY2026", unit: "HC", source: "SWP Master",
    denominator: "Annual HC", datasetStatus: "DATA DUMMY", hasTargetSimulation: true, caveats: [],
  },
};

describe("completed response downloads", () => {
  it.each<DisplayChatMessage>([
    { id: "text", role: "assistant", content: "An answer with no charts." },
    { id: "history", role: "assistant", content: "Restored answer.", storedToolPayloads: [
      { toolName: "generatePortfolioVisual", result: { chart: scatter } },
    ] },
  ])("renders one pair of download buttons for $id", message => {
    const html = renderReply(message);
    expect(html.match(/>Unduh PPT<\/button>/g)).toHaveLength(1);
    expect(html.match(/>Unduh PDF<\/button>/g)).toHaveLength(1);
    expect(html).not.toContain("5-Slide");
  });

  it("offers no downloads for a streaming answer", () => {
    const html = renderReply({ id: "partial", role: "assistant", content: "Partial" }, true);
    expect(html).not.toContain("Unduh PPT");
    expect(html).not.toContain("Unduh PDF");
  });

  it("sends the complete answer, underlying data and chart image for a scatter plot", async () => {
    const image = "data:image/png;base64,AAAA";
    const reply = { content: "# Portfolio\n\nFirst paragraph.\n\nLast paragraph.", charts: [scatter, scatter],
      benchmarks: [], outlooks: [], governanceAlerts: [] };
    const response = await collectReplyExport(reply, new Map([[scatter.id, async () => image]]));
    expect(response.title).toBe("Portfolio");
    expect(response.markdown).toContain(reply.content);
    expect(response.markdown).toContain("| Mining | 1336 |");
    expect(response.markdown).toContain("SWP Master");
    expect(response.visuals).toEqual([{ title: scatter.title, image }]);
    expect(response.charts).toEqual([]);
    const restored = await collectReplyExport(reply, new Map());
    expect(restored.markdown).toBe(response.markdown);
    expect(restored.visuals).toEqual([]);
  });
});
