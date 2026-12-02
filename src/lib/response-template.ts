import { readFile } from "node:fs/promises";
import path from "node:path";
import JSZip from "jszip";
import type PptxGenJS from "pptxgenjs";
import type { jsPDF } from "jspdf";

const templatePath = "LANTIP_Live chat box Strategic Worforce Planning.pptx";
const emuPerInch = 914400;

type Box = { x: number; y: number; w: number; h: number };
type PaintedBox = Box & { color: string };
type TextBox = PaintedBox & { font: string; size: number; bold: boolean; text: string };
type Page = { title: string; body: string[]; page: number; total: number; chart?: boolean };

// These are named shapes in the existing deck. Its first eight shapes repeat on every page.
async function readTemplate() {
  const zip = await JSZip.loadAsync(await readFile(path.join(process.cwd(), templatePath)));
  const xml = await zip.file("ppt/slides/slide1.xml")?.async("string");
  if (!xml) throw new Error("Template LANTIP tidak memiliki slide pertama.");
  const shapes = new Map<string, string>();
  for (const [shape] of xml.matchAll(/<p:sp>[\s\S]*?<\/p:sp>/g)) {
    const name = shape.match(/<p:cNvPr\b[^>]*\bname="([^"]+)"/)?.[1];
    if (name) shapes.set(name, shape);
  }
  function readShape(name: string) {
    const shape = shapes.get(name) ?? "";
    const offset = shape.match(/<a:off x="(\d+)" y="(\d+)"\s*\/>/);
    const extent = shape.match(/<a:ext cx="(\d+)" cy="(\d+)"\s*\/>/);
    const color = shape.match(/<a:srgbClr val="([A-Fa-f0-9]{6})"/)?.[1];
    if (!offset || !extent || !color) throw new Error(`Bentuk template LANTIP tidak valid: ${name}`);
    const box = { x: +offset[1]/emuPerInch, y: +offset[2]/emuPerInch,
      w: +extent[1]/emuPerInch, h: +extent[2]/emuPerInch, color };
    return { shape, box };
  }
  function textBox(name: string): TextBox {
    const { shape, box } = readShape(name);
    const props = shape.match(/<a:rPr\b([^>]*)>/)?.[1] ?? "";
    const font = shape.match(/<a:latin typeface="([^"]+)"/)?.[1];
    const size = Number(props.match(/\bsz="(\d+)"/)?.[1]) / 100;
    if (!font || !size) throw new Error(`Font template LANTIP tidak valid: ${name}`);
    return { ...box, font, size, bold: /\bb="1"/.test(props),
      text: shape.match(/<a:t>([^<]*)<\/a:t>/)?.[1] ?? "" };
  }
  const background = xml.match(/<p:bg>[\s\S]*?<a:srgbClr val="([A-Fa-f0-9]{6})"/)?.[1];
  if (!background) throw new Error("Warna latar template LANTIP tidak tersedia.");
  return {
    background, header: readShape("Shape 0").box, accent: readShape("Shape 1").box,
    footer: readShape("Shape 5").box, kicker: textBox("Text 2"), title: textBox("Text 3"),
    footerText: textBox("Text 6"), pageNumber: textBox("Text 7"),
    lead: textBox("Text 10"), paragraph: textBox("Text 11"),
  };
}

type Template = Awaited<ReturnType<typeof readTemplate>>;
let cachedTemplate: Promise<Template> | undefined;
export function loadResponseTemplate() {
  return cachedTemplate ??= readTemplate().catch(error => {
    cachedTemplate = undefined;
    throw error;
  });
}

function pageElements(t: Template, page: Page) {
  const cover = page.page === 1 && !page.chart && !page.body.length;
  const text = [
    t.kicker,
    { ...t.title, text: cover ? t.title.text : page.title },
    { ...t.footerText, text: "LANTIP  •  STRATEGIC WORKFORCE PLANNING" },
    { ...t.pageNumber, text: [page.page, page.total].map(n => String(n).padStart(2, "0")).join(" / ") },
  ];
  if (cover) {
    text.push({ ...t.lead, x: t.title.x, y: 2.2, w: t.title.w, h: 2.0,
      size: t.lead.size * 1.8, text: page.title });
  } else if (page.chart && page.body.length) {
    text.push({ ...t.paragraph, x: t.title.x, y: 5.45, w: t.header.w - 2 * t.title.x,
      h: 1.2, size: 13, text: page.body.join("\n") });
  } else if (page.body.length) {
    text.push({ ...t.paragraph, x: t.title.x, y: t.header.h + 0.38, w: t.title.w,
      h: t.footer.y - t.header.h - 0.76, size: 17, text: page.body.join("\n\n") });
  }
  return text;
}

export function drawPptxResponseTemplate(slide: PptxGenJS.Slide, t: Template, page: Page) {
  if (!page.chart) slide.background = { color: t.background };
  for (const { color, ...box } of [t.header, t.accent, t.footer]) {
    slide.addShape("rect", { ...box, fill: { color }, line: { transparency: 100 } });
  }
  for (const text of pageElements(t, page)) {
    slide.addText(text.text, { x: text.x, y: text.y, w: text.w, h: text.h,
      color: text.color, fontFace: text.font, fontSize: text.size, bold: text.bold,
      valign: text.h > 2 ? "top" : "middle", align: text.x === t.pageNumber.x ? "right" : "left",
      fit: "shrink", margin: 0 });
  }
}

const pdfFontDirectory = path.join(process.cwd(), "src/assets/response-fonts");
let pdfFontFiles: Promise<Buffer[]> | undefined;

// The source uses Aptos. Embed Liberation Sans for PDF viewers without that font.
export async function drawPdfResponseTemplate(doc: jsPDF, t: Template, page: Page) {
  const pdfFont = "Liberation Sans";
  if (!doc.getFontList()[pdfFont]) {
    const fontNames = ["LiberationSans-Regular.ttf", "LiberationSans-Bold.ttf"];
    const files = await (pdfFontFiles ??= Promise.all(fontNames.map(name =>
      readFile(path.join(pdfFontDirectory, name)))).catch(error => {
        pdfFontFiles = undefined;
        throw error;
      }));
    files.forEach((file, i) => {
      doc.addFileToVFS(fontNames[i], file.toString("base64"));
      doc.addFont(fontNames[i], pdfFont, i ? "bold" : "normal");
    });
  }
  const width = doc.internal.pageSize.getWidth();
  const height = doc.internal.pageSize.getHeight();
  const sx = width / t.header.w;
  const sy = height / (t.footer.y + t.footer.h);
  if (!page.chart) {
    doc.setFillColor("#" + t.background);
    doc.rect(0, 0, width, height, "F");
  }
  for (const box of [t.header, t.accent, t.footer]) {
    doc.setFillColor("#" + box.color);
    doc.rect(box.x*sx, box.y*sy, box.w*sx, box.h*sy, "F");
  }
  for (const box of pageElements(t, page)) {
    const right = box.x === t.pageNumber.x;
    const scale = doc.internal.scaleFactor;
    let size = box.size * sx * scale / 72;
    const boxHeight = box.h * sy;
    doc.setFont(pdfFont, box.bold ? "bold" : "normal");
    doc.setTextColor("#" + box.color);
    doc.setFontSize(size);
    let lines = doc.splitTextToSize(box.text, box.w * sx) as string[];
    while (lines.length * size * 1.13 / scale > boxHeight && size > 2) {
      size *= 0.94;
      doc.setFontSize(size);
      lines = doc.splitTextToSize(box.text, box.w * sx) as string[];
    }
    const textHeight = lines.length * size * 1.13 / scale;
    const y = box.y * sy + (box.h > 2 ? 0 : Math.max(0, (boxHeight - textHeight) / 2));
    doc.text(lines, (right ? box.x + box.w : box.x) * sx, y,
      { baseline: "top", lineHeightFactor: 1.13, align: right ? "right" : "left" });
  }
}
