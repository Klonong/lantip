import type { Nodes, RootContent } from "mdast";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified } from "unified";
import type { Presentation } from "./presentation";
import { presentationChartSchema } from "./presentation-chart";
import type { SwpChartSpec } from "./types";

const markdownParser = unified().use(remarkParse).use(remarkGfm);
type Block = { text: string; heading?: boolean; verbatim?: boolean };

function markdownBlocks(markdown: string): Block[] {
  const tree = markdownParser.parse(markdown);
  const definitions = new Map<string, string>();
  for (const node of tree.children) {
    if (node.type === "definition") definitions.set(node.identifier, node.url);
  }

  function inline(node: Nodes): string {
    if ("value" in node) return node.value;
    if (node.type === "break") return "\n";
    if (node.type === "footnoteReference") return `[${node.label ?? node.identifier}]`;
    const label = "children" in node ? node.children.map(inline).join("") : "alt" in node ? node.alt ?? "" : "";
    const url = "url" in node ? node.url : "identifier" in node ? definitions.get(node.identifier) : undefined;
    return url && label !== url ? [label, `(${url})`].filter(Boolean).join(" ") : label;
  }

  const blocks: Block[] = [];
  function visit(node: RootContent, prefix = ""): void {
    if (node.type === "definition" || node.type === "thematicBreak") return;
    if (node.type === "list") {
      node.children.forEach((item, index) => {
        const marker = node.ordered ? `${(node.start ?? 1) + index}. ` : "• ";
        const checkbox = typeof item.checked === "boolean" ? (item.checked ? "[x] " : "[ ] ") : "";
        item.children.forEach((child, childIndex) =>
          visit(child, childIndex === 0 ? prefix + marker + checkbox : ""));
      });
    } else if (node.type === "blockquote" || node.type === "footnoteDefinition") {
      const marker = node.type === "footnoteDefinition" ? `[${node.label ?? node.identifier}] ` : "";
      node.children.forEach((child, index) => visit(child, index === 0 ? prefix + marker : ""));
    } else if (node.type === "table") {
      const [headers, ...rows] = node.children.map(row => row.children.map(inline));
      if (!headers) return;
      if (!rows.length) blocks.push({ text: headers.join("  |  ") });
      for (const row of rows) {
        // Keep each value paired with its header even when a wide row crosses a page.
        const cells = Array.from({ length: Math.max(headers.length, row.length) }, (_, index) =>
          [headers[index], row[index]].filter(Boolean).join(": "));
        blocks.push({ text: prefix + cells.join("  |  ") });
      }
    } else {
      blocks.push({ text: prefix + inline(node), heading: node.type === "heading", verbatim: node.type === "code" });
    }
  }
  tree.children.forEach(node => visit(node));
  return blocks;
}

// These pages use the same title/body layout in the PPTX and PDF renderers.
// Estimate wrapped lines at the template's standard body font size and
// include the blank line between paragraphs.
const MAX_BODY_CHARS = 210;
const MAX_LINES = 14;
const CHARS_PER_LINE = 64;

function splitParagraph(text: string): string[] {
  const result: string[] = [];
  let line = "";
  for (const word of text.match(/\S+/gu) ?? []) {
    if (line && line.length + word.length + 1 > MAX_BODY_CHARS) {
      result.push(line);
      line = "";
    }
    if (word.length > MAX_BODY_CHARS) {
      // Keep supplementary Unicode characters intact when splitting unbroken URLs or identifiers.
      for (const char of word) {
        if (line.length + char.length > MAX_BODY_CHARS) {
          result.push(line);
          line = "";
        }
        line += char;
      }
    } else {
      line = line ? line + " " + word : word;
    }
  }
  if (line) result.push(line);
  return result;
}

const comparable = (value: string) => value.trim().replace(/^[•*-]\s+/, "").replace(/\s+/g, " ");

export function buildResponsePresentation({
  title, markdown, presentation, charts = [],
}: {
  title?: string;
  markdown: string;
  presentation?: Presentation;
  charts?: SwpChartSpec[];
}): Presentation {
  const blocks = markdownBlocks(markdown);
  const planned = presentation?.slides ?? [];
  const firstHeading = blocks[0]?.heading ? blocks[0].text : undefined;
  const cover = [planned[0]?.title, title?.trim(), firstHeading, charts[0]?.title]
    .find(candidate => candidate && candidate.length <= 160) ?? "Jawaban LANTIP";
  const slides: Presentation["slides"] = [{ title: cover, body: [] }];
  const embeddedIds = new Set<string>();
  const plannedText = [comparable(cover)];

  for (const [index, slide] of planned.entries()) {
    if (index === 0 && !slide.chart && !slide.body.length) continue;
    plannedText.push(comparable(slide.title), ...slide.body.map(comparable));
    if (slide.chart) {
      slides.push({ ...slide, body: [] });
      embeddedIds.add(slide.chart.id);
    }
    if (!slide.chart || slide.body.length) slides.push({ title: slide.title, body: slide.body });
  }

  let section = cover;
  let body: string[] = [];
  let lines = 0;
  let pendingHeading = false;
  function flush() {
    if (body.length || pendingHeading) slides.push({ title: section, body });
    body = [];
    lines = 0;
    pendingHeading = false;
  }
  function append(text: string, verbatim = false) {
    for (const paragraph of text.split(/\r?\n/)) {
      const chunks = verbatim ? paragraph.match(/.{1,105}/gu) ?? [] : splitParagraph(paragraph);
      for (const chunk of chunks) {
        const cost = Math.ceil(chunk.length / CHARS_PER_LINE) + 1;
        if (body.length && (lines + cost > MAX_LINES || body.length >= 6)) flush();
        body.push(chunk);
        lines += cost;
      }
    }
  }
  // Skip only an ordered prefix already present in the prepared slides. Once the
  // answer adds new material, later repetitions still belong in reading order.
  let cursor = 0;
  for (const block of blocks) {
    const found = cursor < plannedText.length ? plannedText.indexOf(comparable(block.text), cursor) : -1;
    const alreadyIncluded = found !== -1;
    cursor = alreadyIncluded ? found + 1 : plannedText.length;
    if (block.heading && block.text.length <= 160) {
      if (pendingHeading && !body.length && section.length + block.text.length < 155) {
        section += " · " + block.text;
        continue;
      }
      flush();
      section = block.text;
      pendingHeading = !alreadyIncluded;
    } else if (!alreadyIncluded) {
      append(block.text, block.verbatim);
    }
  }
  flush();

  for (const chart of charts) {
    if (embeddedIds.has(chart.id)) continue;
    embeddedIds.add(chart.id);
    const embedded = presentationChartSchema.safeParse(chart);
    if (embedded.success) {
      slides.push({ title: chart.title, body: [], chart: embedded.data });
    } else {
      section = chart.title;
      append(chart.subtitle);
      for (const row of chart.tableRows) {
        append(chart.tableColumns.map(col => `${col.label}: ${row[col.key] ?? "—"}`).join("  |  "));
      }
      append([chart.provenance.source, chart.provenance.period, chart.provenance.datasetStatus].join("  |  "));
      chart.notes.forEach(note => append(note));
      flush();
    }
  }
  return { slides };
}

export type ResponsePage = Presentation["slides"][number] & { image?: string; notes?: string };
type ExportResponse = Parameters<typeof buildResponsePresentation>[0] & {
  requestedSlideCount?: number;
  visuals?: Array<{ title: string; image: string }>;
};

export class SlideCountError extends Error {}

function compactTextPages([cover, ...content]: ResponsePage[]): ResponsePage[] {
  const compacted = [cover];
  let current: ResponsePage | undefined;
  let lines = 0;
  const countLines = (body: string[]) => body.reduce((total, paragraph) =>
    total + paragraph.split("\n").reduce((wrapped, line) =>
      wrapped + Math.max(1, Math.ceil(line.length / CHARS_PER_LINE)), 0) + 1, 0);

  for (const page of content) {
    if (page.chart || page.image) {
      compacted.push(page);
      current = undefined;
      continue;
    }
    const body = current?.title === page.title && page.body.length
      ? page.body
      : [[page.title, ...page.body.slice(0, 1)].join("\n"), ...page.body.slice(1)];
    const addedLines = countLines(body);
    if (current && lines + addedLines <= MAX_LINES) {
      current.body.push(...body);
      lines += addedLines;
    } else {
      current = { ...page, body: [...page.body] };
      compacted.push(current);
      lines = countLines(page.body);
    }
  }
  return compacted;
}

/** Retain short action sections visibly on a fixed-length plan, even if the
 * assistant added them after the plan tool finished. */
function attachResponseInsights(pages: ResponsePage[], markdown: string) {
  const blocks = markdownBlocks(markdown);
  const last = pages[pages.length - 1];
  for (const [name, pattern] of [
    ["Next Insight", /^(?:next\s+)?insights?\b/i],
    ["Recommendation / Takeaways", /^(?:recommendations?|rekomendasi|takeaways?)\b/i],
  ] as const) {
    if (pages.some(page => [page.title, ...page.body].some(line => pattern.test(comparable(line))))) continue;
    const index = blocks.findIndex(block => pattern.test(comparable(block.text)));
    if (index < 0) continue;
    const heading = comparable(blocks[index].text);
    const inline = heading.match(/^[^:]+:\s*(.+)$/)?.[1];
    const next = blocks[index + 1];
    const detail = inline || (next && !next.heading ? comparable(next.text) : "");
    if (detail) last.body.push(`${name}: ${detail}`);
  }
}

export function buildResponsePages(response: ExportResponse): ResponsePage[] {
  const count = response.requestedSlideCount;
  if (count && response.presentation?.slides.length === count) {
    const pages: ResponsePage[] = response.presentation.slides.map(slide => ({ ...slide, body: [...slide.body] }));
    const used = new Set(pages.map(page => page.chart?.id));
    for (const chart of response.charts ?? []) {
      if (used.has(chart.id)) continue;
      const embedded = presentationChartSchema.safeParse(chart);
      const target = pages.find(page => !page.chart && comparable(page.title).toLowerCase() === comparable(chart.title).toLowerCase());
      if (target && embedded.success) target.chart = embedded.data;
    }
    for (const visual of response.visuals ?? []) {
      const target = pages.find(page => !page.chart && !page.image && comparable(page.title).toLowerCase() === comparable(visual.title).toLowerCase());
      if (target) target.image = visual.image;
    }
    attachResponseInsights(pages, response.markdown);
    // Keep the complete transcript accessible without inserting an extra slide.
    if (response.markdown.trim()) pages[pages.length - 1].notes = response.markdown;
    return pages;
  }

  const automatic = buildResponsePresentation(response);
  const pages: ResponsePage[] = [
    ...automatic.slides, ...(response.visuals ?? []).map(visual => ({ ...visual, body: [] })),
  ];
  if (!count) return compactTextPages(pages);
  if (count === pages.length) return pages;

  // Older saved conversations can predate prepared presentations. Reflow their
  // actual text and visuals into the requested number of content pages.
  const [cover, ...contents] = pages;
  const countWithContent = count === 1 ? 1 : count - 1;
  const visuals = contents.filter(page => page.chart || page.image);
  if (visuals.length > countWithContent) throw new SlideCountError("Jumlah visual melebihi jumlah slide yang diminta. Buat ulang jawaban untuk mengelompokkan visual.");
  const lines = contents.flatMap(page => page.body.map(text => ({ title: page.title, text })));
  const textPages = Math.max(0, countWithContent - visuals.length);
  if (lines.length < textPages) {
    const sentences = lines.flatMap(line => line.text.split(/(?<=[.!?])\s+/u)
      .map(text => ({ title: line.title, text: text.trim() })).filter(line => line.text));
    if (sentences.length >= textPages) lines.splice(0, lines.length, ...sentences);
  }
  if (textPages > lines.length) throw new SlideCountError("Jawaban tersimpan terlalu singkat untuk jumlah slide yang diminta. Buat ulang jawaban agar Lantip menyiapkan setiap slide.");
  const result: ResponsePage[] = count === 1 ? [] : [cover];
  for (let i = 0; i < textPages; i++) {
    const group = lines.slice(Math.floor(i * lines.length / textPages), Math.floor((i + 1) * lines.length / textPages));
    const body: string[] = [];
    let title = group[0].title;
    for (const line of group) {
      if (line.title !== title) body.push(line.title);
      title = line.title;
      body.push(line.text);
    }
    result.push({ title: group[0].title, body });
  }
  result.push(...visuals.map(page => ({ ...page, body: [...page.body] })));
  if (count === 1) result[0].title = cover.title;
  attachResponseInsights(result, response.markdown);
  result[result.length - 1].notes = response.markdown;
  return result;
}
