import fs from "node:fs";
import path from "node:path";
import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
  HeadingLevel,
  ImageRun,
  LevelFormat,
  Packer,
  PageBreak,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableOfContents,
  TableRow,
  TextRun,
  WidthType,
} from "docx";

const BRAND = {
  blue: "1D4ED8",
  indigo: "4F46E5",
  navy: "0F172A",
  slate: "334155",
  muted: "64748B",
  border: "CBD5E1",
  lightBg: "F8FAFC",
  blueTint: "EFF6FF",
  amberBg: "FFFBEB",
  amberBorder: "D97706",
  amberText: "78350F",
  emeraldBg: "ECFDF5",
  emeraldBorder: "059669",
  emeraldText: "065F46",
  roseBg: "FFF1F2",
  roseBorder: "E11D48",
  roseText: "881337",
  white: "FFFFFF",
};

const FONT = "Segoe UI";

function p(text: string, opts?: { bold?: boolean; italic?: boolean; color?: string; size?: number; after?: number; before?: number; align?: (typeof AlignmentType)[keyof typeof AlignmentType] }): Paragraph {
  return new Paragraph({
    alignment: opts?.align,
    spacing: { before: opts?.before ?? 0, after: opts?.after ?? 120, line: 276 },
    children: [
      new TextRun({
        text,
        font: FONT,
        size: opts?.size ?? 21, // 10.5pt
        bold: opts?.bold,
        italics: opts?.italic,
        color: opts?.color ?? BRAND.slate,
      }),
    ],
  });
}

function richP(
  runs: Array<{ text: string; bold?: boolean; italic?: boolean; color?: string; code?: boolean }>,
  after = 120
): Paragraph {
  return new Paragraph({
    spacing: { after, line: 276 },
    children: runs.map(
      (r) =>
        new TextRun({
          text: r.text,
          font: r.code ? "Consolas" : FONT,
          size: r.code ? 19 : 21,
          bold: r.bold,
          italics: r.italic,
          color: r.color ?? (r.code ? BRAND.blue : BRAND.slate),
          shading: r.code
            ? { type: ShadingType.CLEAR, color: "auto", fill: "F1F5F9" }
            : undefined,
        })
    ),
  });
}

function h1(text: string, pageBreakBefore = false): Paragraph {
  return new Paragraph({
    heading: HeadingLevel.HEADING_1,
    pageBreakBefore,
    spacing: { before: pageBreakBefore ? 0 : 280, after: 140 },
    border: {
      bottom: { style: BorderStyle.SINGLE, size: 12, color: BRAND.blue, space: 4 },
    },
    children: [
      new TextRun({
        text,
        font: FONT,
        size: 32,
        bold: true,
        color: BRAND.navy,
      }),
    ],
  });
}

function h2(text: string): Paragraph {
  return new Paragraph({
    heading: HeadingLevel.HEADING_2,
    spacing: { before: 220, after: 100 },
    children: [
      new TextRun({
        text,
        font: FONT,
        size: 26,
        bold: true,
        color: BRAND.blue,
      }),
    ],
  });
}

function h3(text: string): Paragraph {
  return new Paragraph({
    heading: HeadingLevel.HEADING_3,
    spacing: { before: 160, after: 80 },
    children: [
      new TextRun({
        text,
        font: FONT,
        size: 22,
        bold: true,
        color: BRAND.navy,
      }),
    ],
  });
}

function bullet(lead: string, body: string): Paragraph {
  return new Paragraph({
    numbering: { reference: "lantip-bullets", level: 0 },
    spacing: { after: 80, line: 268 },
    children: [
      new TextRun({ text: lead, font: FONT, size: 21, bold: true, color: BRAND.navy }),
      new TextRun({ text: body, font: FONT, size: 21, color: BRAND.slate }),
    ],
  });
}

function calloutBox(
  title: string,
  body: string,
  tone: "blue" | "amber" | "emerald" | "rose" = "blue"
): Table {
  const palette = {
    blue: { bg: BRAND.blueTint, border: BRAND.blue, titleColor: BRAND.blue, textColor: BRAND.navy },
    amber: { bg: BRAND.amberBg, border: BRAND.amberBorder, titleColor: BRAND.amberText, textColor: BRAND.amberText },
    emerald: { bg: BRAND.emeraldBg, border: BRAND.emeraldBorder, titleColor: BRAND.emeraldText, textColor: BRAND.emeraldText },
    rose: { bg: BRAND.roseBg, border: BRAND.roseBorder, titleColor: BRAND.roseText, textColor: BRAND.roseText },
  }[tone];

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({
        children: [
          new TableCell({
            shading: { type: ShadingType.CLEAR, color: "auto", fill: palette.bg },
            margins: { top: 140, bottom: 140, left: 200, right: 180 },
            borders: {
              top: { style: BorderStyle.SINGLE, size: 4, color: palette.border },
              bottom: { style: BorderStyle.SINGLE, size: 4, color: palette.border },
              right: { style: BorderStyle.SINGLE, size: 4, color: palette.border },
              left: { style: BorderStyle.SINGLE, size: 24, color: palette.border },
            },
            children: [
              new Paragraph({
                spacing: { after: 60 },
                children: [
                  new TextRun({
                    text: title,
                    font: FONT,
                    size: 21,
                    bold: true,
                    color: palette.titleColor,
                  }),
                ],
              }),
              new Paragraph({
                spacing: { after: 0, line: 268 },
                children: [
                  new TextRun({
                    text: body,
                    font: FONT,
                    size: 20,
                    color: palette.textColor,
                  }),
                ],
              }),
            ],
          }),
        ],
      }),
    ],
  });
}

function styledTable(headers: string[], rows: string[][], colWidths?: number[]): Table {
  const headerRow = new TableRow({
    tableHeader: true,
    children: headers.map(
      (h, idx) =>
        new TableCell({
          width: colWidths ? { size: colWidths[idx], type: WidthType.PERCENTAGE } : undefined,
          shading: { type: ShadingType.CLEAR, color: "auto", fill: BRAND.navy },
          margins: { top: 110, bottom: 110, left: 130, right: 130 },
          borders: {
            top: { style: BorderStyle.SINGLE, size: 4, color: BRAND.navy },
            bottom: { style: BorderStyle.SINGLE, size: 8, color: BRAND.blue },
            left: { style: BorderStyle.SINGLE, size: 4, color: BRAND.navy },
            right: { style: BorderStyle.SINGLE, size: 4, color: BRAND.navy },
          },
          children: [
            new Paragraph({
              spacing: { after: 0 },
              children: [
                new TextRun({
                  text: h,
                  font: FONT,
                  size: 19,
                  bold: true,
                  color: BRAND.white,
                }),
              ],
            }),
          ],
        })
    ),
  });

  const bodyRows = rows.map(
    (row, rIdx) =>
      new TableRow({
        children: row.map(
          (cell, cIdx) =>
            new TableCell({
              width: colWidths ? { size: colWidths[cIdx], type: WidthType.PERCENTAGE } : undefined,
              shading: {
                type: ShadingType.CLEAR,
                color: "auto",
                fill: rIdx % 2 === 0 ? BRAND.white : BRAND.lightBg,
              },
              margins: { top: 90, bottom: 90, left: 130, right: 130 },
              borders: {
                top: { style: BorderStyle.SINGLE, size: 4, color: BRAND.border },
                bottom: { style: BorderStyle.SINGLE, size: 4, color: BRAND.border },
                left: { style: BorderStyle.SINGLE, size: 4, color: BRAND.border },
                right: { style: BorderStyle.SINGLE, size: 4, color: BRAND.border },
              },
              children: [
                new Paragraph({
                  spacing: { after: 0, line: 250 },
                  children: [
                    new TextRun({
                      text: cell,
                      font: FONT,
                      size: 19,
                      bold: cIdx === 0,
                      color: cIdx === 0 ? BRAND.navy : BRAND.slate,
                    }),
                  ],
                }),
              ],
            })
        ),
      })
  );

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [headerRow, ...bodyRows],
  });
}

function spacer(after = 120): Paragraph {
  return new Paragraph({ spacing: { after }, children: [] });
}

function figureBlock(
  imgPath: string,
  width: number,
  height: number,
  caption: string,
  altTitle: string,
  altDescription: string
): Paragraph[] {
  const fullPath = path.resolve(process.cwd(), imgPath);
  if (!fs.existsSync(fullPath)) {
    return [p(`[Figure unavailable: ${imgPath}]`, { italic: true, color: BRAND.muted })];
  }
  const data = fs.readFileSync(fullPath);
  return [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 120, after: 80 },
      children: [
        new ImageRun({
          type: "png",
          data,
          transformation: { width, height },
          altText: {
            name: altTitle,
            title: altTitle,
            description: altDescription,
          },
        }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 180 },
      children: [
        new TextRun({
          text: caption,
          font: FONT,
          size: 18,
          italics: true,
          color: BRAND.muted,
        }),
      ],
    }),
  ];
}

async function main() {
  const avatarPath = path.resolve(process.cwd(), "public/lantip-avatar.png");
  const avatarData = fs.existsSync(avatarPath) ? fs.readFileSync(avatarPath) : null;

  const doc = new Document({
    creator: "Corporate HR / Organization Effectiveness — LANTIP SWP AI Team",
    title: "LANTIP — Complete Staff User Guide & Workflow Documentation",
    description:
      "Plain-language onboarding guide, end-to-end workflow, feature walkthrough, governance rules, and prompt cheat sheet for LANTIP Workforce Intelligence Live Chat.",
    styles: {
      default: {
        document: {
          run: { font: FONT, size: 21, color: BRAND.slate },
          paragraph: { spacing: { line: 276, after: 120 } },
        },
      },
    },
    numbering: {
      config: [
        {
          reference: "lantip-bullets",
          levels: [
            {
              level: 0,
              format: LevelFormat.BULLET,
              text: "•",
              alignment: AlignmentType.LEFT,
              style: {
                paragraph: { indent: { left: 420, hanging: 240 } },
              },
            },
          ],
        },
      ],
    },
    sections: [
      {
        properties: {
          titlePage: true,
          page: {
            margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 }, // ~2cm margins
          },
        },
        headers: {
          first: new Header({ children: [] }),
          default: new Header({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                border: {
                  bottom: { style: BorderStyle.SINGLE, size: 6, color: BRAND.border, space: 4 },
                },
                children: [
                  new TextRun({
                    text: "LANTIP — Staff User Guide & Workflow Documentation  |  Corporate HR / OE",
                    font: FONT,
                    size: 17,
                    color: BRAND.muted,
                  }),
                ],
              }),
            ],
          }),
        },
        footers: {
          first: new Footer({ children: [] }),
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                border: {
                  top: { style: BorderStyle.SINGLE, size: 6, color: BRAND.border, space: 4 },
                },
                children: [
                  new TextRun({
                    text: "Internal Staff Guide • LANTIP SWP AI (v2.0 • PostgreSQL + IMF/World Bank)  •  Page ",
                    font: FONT,
                    size: 17,
                    color: BRAND.muted,
                  }),
                  new TextRun({
                    children: [PageNumber.CURRENT],
                    font: FONT,
                    size: 17,
                    bold: true,
                    color: BRAND.slate,
                  }),
                  new TextRun({
                    text: " of ",
                    font: FONT,
                    size: 17,
                    color: BRAND.muted,
                  }),
                  new TextRun({
                    children: [PageNumber.TOTAL_PAGES],
                    font: FONT,
                    size: 17,
                    bold: true,
                    color: BRAND.slate,
                  }),
                ],
              }),
            ],
          }),
        },
        children: [
          // =========================================================================
          // COVER PAGE
          // =========================================================================
          spacer(500),
          ...(avatarData
            ? [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  spacing: { after: 220 },
                  children: [
                    new ImageRun({
                      type: "png",
                      data: avatarData,
                      transformation: { width: 116, height: 132 },
                      altText: {
                        name: "LANTIP Mascot",
                        title: "LANTIP Mascot Logo",
                        description: "Official LANTIP Workforce Strategist AI mascot illustration",
                      },
                    }),
                  ],
                }),
              ]
            : []),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { after: 100 },
            children: [
              new TextRun({
                text: "CORPORATE HR / ORGANIZATION EFFECTIVENESS",
                font: FONT,
                size: 20,
                bold: true,
                color: BRAND.blue,
              }),
            ],
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { after: 140 },
            children: [
              new TextRun({
                text: "LANTIP — Workforce Intelligence Live Chat",
                font: FONT,
                size: 46,
                bold: true,
                color: BRAND.navy,
              }),
            ],
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { after: 200 },
            children: [
              new TextRun({
                text: "Complete Staff Onboarding Guide, Workflow Handbook & Feature Manual",
                font: FONT,
                size: 26,
                color: BRAND.slate,
              }),
            ],
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { after: 420 },
            children: [
              new TextRun({
                text: '"Right capability, right size, right cost — augmented, not added."',
                font: FONT,
                size: 22,
                italics: true,
                color: BRAND.indigo,
              }),
            ],
          }),
          styledTable(
            ["Document Control", "Details"],
            [
              ["Intended Audience", "All Corporate HR, Organization Effectiveness (OE), Business Unit HRBP, and Management Staff — zero technical or AI background required."],
              ["System Version", "LANTIP SWP AI v2.0 (P0 KPI + P1 Charts & Waterfall + P2 Industry Outlook + Global Economic AI Forecast)"],
              ["Database & AI Engine", "PostgreSQL Master Store (100% SQL-migrated, zero Excel dependency) • Google Gemini AI • Live IMF WEO & World Bank Open Data APIs"],
              ["Human Governance", "Human Owner: SWP Sr Expert  •  Final Approver: OE Division Head"],
              ["Current Dataset Status", "DATA DUMMY (Pilot FY2020–FY2026; FY2026* = Target Simulation) — ready for client HRIS/ERP cutover"],
              ["Last Updated", "November 2026"],
            ],
            [30, 70]
          ),
          spacer(260),
          calloutBox(
            "How to Read This Guide",
            "You do not need any programming, database, or AI experience to use LANTIP. Start with Chapters 1–3 (10 minutes) to learn what LANTIP is, how the daily workflow works, and what every button on screen does. Use Chapters 4–7 as a practical desk reference whenever you need to generate charts, check 2027–2029 forecasts, or copy-paste ready-made questions.",
            "blue"
          ),

          // =========================================================================
          // TABLE OF CONTENTS PAGE
          // =========================================================================
          new Paragraph({ children: [new PageBreak()] }),
          h1("Table of Contents"),
          p("In Microsoft Word, right-click the table below and choose \"Update Field\" to refresh exact page numbers after any edits.", {
            italic: true,
            color: BRAND.muted,
            size: 19,
          }),
          new TableOfContents("Table of Contents", {
            hyperlink: true,
            headingStyleRange: "1-2",
          }),
          spacer(200),
          h2("Quick Chapter Roadmap"),
          styledTable(
            ["Chapter", "What You Will Learn", "Best For"],
            [
              ["1. What Is LANTIP?", "Plain-English overview, what LANTIP can and cannot do, and simple definitions of SWP terms.", "Everyone (Start Here)"],
              ["2. End-to-End Staff Workflow", "The 6-step daily workflow from asking a question to getting OE Division Head approval.", "New HR & HRBP Staff"],
              ["3. Tour of the LANTIP Screen", "Annotated walkthrough of the header, chat history sidebar, quick bar, and buttons.", "First-Time Users"],
              ["4. Every Feature Explained", "P0 KPI Q&A, P1 Charts & Waterfall, P2 Industry Outlook, and AI Macro Forecast (IMF/World Bank).", "Daily Analysts & HRBPs"],
              ["5. Data & Charts Explorer", "How to use all 5 interactive tabs without even typing a chat question.", "Visual & Deck Builders"],
              ["6. Governance, Privacy & Rules", "The 4 mandatory SWP rules, Zero-PII privacy boundary, and Do's & Don'ts.", "All Staff & Approvers"],
              ["7. Prompt Cheat Sheet", "12 copy-paste questions in Bahasa Indonesia & English for instant results.", "Daily Desk Reference"],
              ["8. Troubleshooting & IT Guide", "Common messages explained + database migration & HRIS sync commands.", "SWP Sr Expert & IT Support"],
            ],
            [24, 52, 24]
          ),

          // =========================================================================
          // CHAPTER 1 — WHAT IS LANTIP?
          // =========================================================================
          h1("1. What Is LANTIP? (Plain-English Introduction)", true),
          p(
            "LANTIP (Workforce Intelligence Live Chat) is Corporate HR & Organization Effectiveness's internal AI assistant for Strategic Workforce Planning (SWP). Instead of hunting through multiple spreadsheets, manually calculating Revenue per Headcount, or building charts from scratch in PowerPoint, staff can ask LANTIP a question in plain Bahasa Indonesia or English and receive verified numbers, executive-ready charts, and source-cited industry outlooks in seconds."
          ),
          h2("Why You Can Trust LANTIP's Numbers"),
          p(
            "Ordinary AI chatbots sometimes \"guess\" math or invent facts. LANTIP is engineered differently: every single Headcount, Revenue, Productivity, and Global Economic figure is calculated directly by our PostgreSQL database — never guessed by the AI. The AI only translates your question into a database query, explains the verified numbers in executive language, and renders interactive charts below its answer."
          ),
          spacer(60),
          calloutBox(
            "Important: LANTIP Supports Decisions — Humans Own Them",
            "LANTIP is an advisory tool, NOT an automated decision-maker. It will NEVER automatically approve hiring, headcount reductions, layoffs, or Manpower Planning (MPP) changes. Every workforce recommendation remains owned by the SWP Sr Expert and requires formal approval from the OE Division Head.",
            "amber"
          ),
          spacer(140),
          h2("Simple Glossary of Terms Used in LANTIP"),
          styledTable(
            ["Term / Label", "Plain-English Meaning"],
            [
              ["SWP", "Strategic Workforce Planning — planning the right workforce capability, size, and cost across all Business Units."],
              ["BU", "Business Unit — one of the 10 operating companies tracked in LANTIP (e.g., Bunga Batu Bara, Bank Milik Kita)."],
              ["HC (Headcount)", "Total number of employees in a Business Unit (measured as an annual snapshot per fiscal year)."],
              ["Revenue / HC (Productivity)", "LANTIP's official SWP Productivity KPI: Total Revenue (IDR) divided by Headcount, reported in Rp miliar per employee per year."],
              ["MPP", "Manpower Planning — formal staffing budget and hiring/adjustment plan owned by HR and approved by leadership."],
              ["DATA DUMMY / FY2026*", "Label reminding staff that pilot numbers (FY2020–FY2026) are simulated dummy data, and FY2026* is an illustrative target simulation — NOT official corporate financials."],
              ["HC Waterfall (IN–OUT)", "A bridge chart showing how Headcount changed from Opening HC to Closing HC via Hires/Transfers IN and Resignations/Exits OUT."],
              ["Industry Outlook (P2)", "2027–2029 macro-industry trends sourced strictly from approved global institutions (IEA, World Bank, IMF, OECD) linked to our 8 industries."],
              ["AI Macro Forecast (IMF/WB)", "Deterministic 2027–2029 Base, Upside, and Downside scenario projections combining BU history with live IMF WEO & World Bank economic APIs."],
              ["PII", "Personally Identifiable Information (employee names, NIK, salaries, emails, home addresses). Strictly prohibited inside LANTIP."],
            ],
            [28, 72]
          ),

          // =========================================================================
          // CHAPTER 2 — COMPLETE END-TO-END WORKFLOW
          // =========================================================================
          h1("2. Complete Staff Workflow (Step-by-Step)", true),
          p(
            "If you have never used LANTIP before, follow this simple 6-step workflow from start to finish. Every session is automatically saved in PostgreSQL so you can revisit or export your analysis anytime."
          ),
          styledTable(
            ["Step", "What You Do", "What LANTIP Does Behind the Scenes", "Your Output"],
            [
              [
                "Step 1: Open & Check Status",
                "Open LANTIP in your browser. Look at the top-right green badge (PostgreSQL) and DATA DUMMY badge.",
                "Verifies live connection to PostgreSQL Master Store and loads your previous chat history in the left sidebar.",
                "Ready workspace with 6 clickable starter questions.",
              ],
              [
                "Step 2: Ask or Pick a Quick Action",
                "Either click one of the 6 starter cards, pick a BU in the bottom Quick Bar, or type your own question in plain Indonesian/English and press Enter.",
                "Gemini AI reads your intent and calls the exact deterministic PostgreSQL tool (KPI lookup, chart builder, comparison, outlook, or macro forecast).",
                "A live streaming answer with verified figures and provenance footer.",
              ],
              [
                "Step 3: Inspect Visuals & Caveats",
                "Review the interactive ECharts card below the reply. Hover over bars/lines for exact figures, toggle Bar/Line or Tabel, and read any amber Governance Alert.",
                "Automatically flags FY2026* target simulation bars with diagonal stripes and triggers Rule 3 warnings on cross-industry comparisons.",
                "Audit-safe understanding of numbers, trends, and caveats.",
              ],
              [
                "Step 4: Explore Deeper (Optional)",
                "Click a suggested follow-up chip under the reply, OR click Data & Charts (or press Ctrl+K) to browse all 10 BUs, Industry Outlook, and AI Macro Forecast.",
                "Keeps conversation memory across turns and persists every Q&A and chart payload into PostgreSQL (Riwayat SWP).",
                "Complete multi-angle analysis (internal + external macro).",
              ],
              [
                "Step 5: Export for Slides or Reports",
                "Click Slide PNG (for PowerPoint), CSV (for spreadsheets), or Export Ringkasan (.md) in the sidebar for a full executive transcript.",
                "Automatically embeds the chart title, takeaway, source, and DATA DUMMY footer into the PNG so context is never lost on slides.",
                "Presentation-ready assets ready to paste into HR decks.",
              ],
              [
                "Step 6: Human Review & Approval",
                "Share your exported brief and charts with the SWP Sr Expert for validation, then route formal MPP proposals to the OE Division Head.",
                "Logs audit metadata (zero employee PII) and preserves the chat session in PostgreSQL for governance traceability.",
                "Evidence-based, human-approved SWP decision.",
              ],
            ],
            [14, 28, 34, 24]
          ),
          spacer(140),
          calloutBox(
            "Pro Tip for Busy HR Staff: You Don't Even Have to Type!",
            "If you are in a hurry before a management meeting, select a Business Unit from the dropdown right above the chat box (e.g., \"Bunga Batu Bara\") and click one of the 5 instant buttons: KPI 2026, Chart 3 Thn, Rev vs HC, Outlook 2027–2029, or AI Forecast (IMF/WB). LANTIP will run the full analysis automatically.",
            "emerald"
          ),

          // =========================================================================
          // CHAPTER 3 — TOUR OF THE LANTIP SCREEN
          // =========================================================================
          h1("3. Tour of the LANTIP Screen (Every Button Explained)", true),
          p(
            "Below is the main LANTIP desktop workspace. On mobile phones or tablets, the left sidebar automatically folds into a slide-out history button so the screen stays clean with zero horizontal scrolling."
          ),
          ...figureBlock(
            "docs/assets/lantip-desktop-workspace.png",
            560,
            350,
            "Figure 1: LANTIP Main Desktop Workspace showing the Riwayat SWP sidebar (left), header status badges (top), 6 starter UAT cards (center), and BU Quick Context Bar (bottom).",
            "LANTIP Desktop Workspace",
            "Screenshot of the LANTIP Workforce Intelligence Live Chat main desktop interface with sidebar, header, starter cards, and chat composer"
          ),
          h2("Zone-by-Zone Screen Breakdown"),
          styledTable(
            ["Screen Area", "Element / Button", "What It Does"],
            [
              ["Top Header", "LANTIP + SWP AI • P0–P2 (v2.0) + DATA DUMMY", "Identifies the active AI version and clearly reminds you whether the database currently holds DATA DUMMY (pilot) or ACTUAL production data."],
              ["Top Header", "PostgreSQL Status Pill (Green Dot)", "Confirms LANTIP is connected to PostgreSQL. Click or hover to verify live database readiness."],
              ["Top Header", "Data & Charts Button (Ctrl+K)", "Opens the slide-over SWP Master Data & Visual Explorer drawer with 5 interactive tabs (detailed in Chapter 5)."],
              ["Top Header", "Baru Button (when chatting)", "Starts a fresh conversation without deleting your previous chat (your old chat stays saved in Riwayat SWP)."],
              ["Left Sidebar", "Riwayat SWP (Chat History)", "Lists every saved conversation stored in PostgreSQL. Click any past session to reopen both the text and its charts; click the trash icon to delete."],
              ["Left Sidebar", "Export Ringkasan (.md)", "Downloads the entire active conversation as a clean Markdown executive brief for meeting notes or email summaries."],
              ["Center Canvas", "6 Starter UAT Cards", "One-click example questions demonstrating KPI lookup, 3-year chart, 2-panel Revenue vs HC, Waterfall guard, P2 Outlook, and 10-BU Scatter."],
              ["Center Canvas", "Salin / Ulangi / Follow-Up Chips", "Under every LANTIP reply: copy the text (Salin), regenerate the answer (Ulangi), or click a blue follow-up chip to dig deeper."],
              ["Bottom Composer", "BU Selector + 5 Quick Buttons", "Pick any of the 10 Business Units and click KPI 2026, Chart 3 Thn, Rev vs HC, Outlook 2027–2029, or AI Forecast (IMF/WB)."],
              ["Bottom Composer", "Chat Input Box & Send / Stop", "Type your question. Press Enter to send, Shift+Enter for a new line, or click Stop while LANTIP is streaming to cancel mid-reply."],
            ],
            [18, 30, 52]
          ),

          // =========================================================================
          // CHAPTER 4 — EVERY FEATURE EXPLAINED IN DETAIL
          // =========================================================================
          h1("4. Deep Dive: Every Feature in LANTIP", true),
          p(
            "LANTIP is organized into four integrated capability layers: P0 (KPI Q&A), P1 (SWP Charts & Conditional Waterfall), P2 (Source-Cited Industry Outlook), and the Global Economic AI Macro Forecast Engine."
          ),

          h2("4.1 Feature P0 — Deterministic SWP KPI Lookup"),
          p(
            "Ask about Headcount, Revenue, or Revenue per Headcount for any single Business Unit, an industry group, or the entire 10-BU portfolio across FY2020–FY2026. LANTIP queries PostgreSQL directly using the official formula:"
          ),
          richP([
            { text: "Official Formula:  ", bold: true },
            { text: "Revenue per HC (Rp miliar / HC / year) = Revenue (IDR) ÷ Headcount ÷ 1,000,000,000", code: true },
          ]),
          p("Every numeric answer automatically includes a single-line Provenance Footer stating Fiscal Year, Business Unit, Source, and Dataset Status (e.g., DATA DUMMY — FY2026 simulasi target)."),
          h3("All 10 Business Units in the PostgreSQL Master Store (FY2026* Baseline)"),
          styledTable(
            ["Code", "Business Unit", "Excel / Master Industry", "Outlook Sector", "FY2026* HC", "FY2026* Revenue", "FY2026* Rev/HC"],
            [
              ["BBB", "Bunga Batu Bara", "Mining", "Coal Mining", "818", "Rp27,6 triliun", "Rp33,74 miliar/HC"],
              ["GMR", "Gerakan Mineral Resources", "Mining", "Coal Mining", "518", "Rp21,2 triliun", "Rp40,93 miliar/HC"],
              ["BMK", "Bank Milik Kita", "Financial Services", "Banking", "2.431", "Rp4,45 triliun", "Rp1,83 miliar/HC"],
              ["ASM", "Asuransi Santosa Mandiri", "Financial Services", "Insurance", "280", "Rp1,88 triliun", "Rp6,71 miliar/HC"],
              ["PGM", "Petrochemical Gresik Merdeka", "Petrochemical", "Petrochemical", "664", "Rp12,1 triliun", "Rp18,22 miliar/HC"],
              ["SSM", "Sinar Surya Merekah", "Renewable Energy", "Renewable Energy", "814", "Rp2,48 triliun", "Rp3,05 miliar/HC"],
              ["EBJ", "Energy Berjaya", "Trading", "Trading", "422", "Rp7,85 triliun", "Rp18,60 miliar/HC"],
              ["PLT", "Politeknik", "Education", "Education", "119", "Rp151 miliar", "Rp1,27 miliar/HC"],
              ["IBB", "Institut Bina Bandung", "Education", "Education", "344", "Rp291 miliar", "Rp0,85 miliar/HC"],
              ["NPM", "Nickel Permata Mandiri", "Nickel", "Nickel", "113", "Rp5,15 triliun", "Rp45,58 miliar/HC"],
              ["TOTAL", "Group Portfolio (10 BUs)", "7 Master Industries", "8 Outlook Sectors", "6.523", "Rp83,15 triliun", "Rp12,75 miliar/HC"],
            ],
            [9, 25, 16, 15, 10, 12, 13]
          ),
          spacer(140),

          h2("4.2 Feature P1 — Audit-Grade SWP Visuals, Waterfall Guard & Slide Export"),
          p(
            "Whenever you ask LANTIP to \"tampilkan chart\", \"bandingkan\", or \"plot\", an interactive Apache ECharts card renders directly inside the chat. Every chart enforces strict visual honesty (zero-baseline axes, clear target-simulation hatching, and Rule 3 warnings)."
          ),
          bullet("Standard SWP Column & Line Charts: ", "Shows Headcount, Revenue, or Revenue/HC over time with blue bars, direct data labels, a Bar/Line switcher, and diagonal blue stripes on FY2026* so simulated targets are never confused with historical actuals."),
          bullet("Revenue vs. HC (Perceptual-Honesty Modes): ", "Defaults to a clean 2-Panel stacked layout (avoiding misleading dual-axis visual illusions), with one-click buttons to switch to Index = 100 (proportional growth comparison) or signposted Dual Axis."),
          bullet("10-BU Small Multiples Grid: ", "Displays all 10 Business Units side-by-side (2020–2026*) so lines never tangle. Toggle between Skala Seragam (shared Y-axis for honest size comparison) and Skala Mandiri (independent Y-axis to inspect smaller BUs like Politeknik)."),
          bullet("Portfolio Positioning Scatter (HC vs. Revenue/HC): ", "Maps all 10 BUs by Headcount (X-axis) vs. Revenue/HC (Y-axis) with distinct color + shape markers per industry, median crosshairs (HC = 470, Rev/HC = Rp12,47M), and an automatic Rule 3 Cross-Industry Guard banner."),
          bullet("Conditional HC Waterfall (IN–OUT Bridge): ", "Checks the PostgreSQL hc_movements table. If actual movement rows (Hires, Transfers IN/OUT, Resignations, Exits) have NOT been synced yet, LANTIP refuses to invent fake IN/OUT numbers and safely displays actual annual HC snapshots instead. Once HRIS movement data is synced via POST /api/swp/sync, the full reconciled IN–OUT bridge automatically activates and flags any unexplained variance."),
          bullet("Accessibility & Slide Export Controls (Top-Right of Every Chart): ", "CVD (adds colorblind-safe / black-and-white print textures), Tabel (switches chart into a screen-reader-friendly data table), Slide PNG (downloads a high-DPI PowerPoint-ready image with title, takeaway, source, and DATA DUMMY footer baked in), and CSV (downloads raw tabular data)."),
          ...figureBlock(
            "docs/assets/lantip-portfolio-scatter.png",
            560,
            350,
            "Figure 2: Portfolio Positioning Scatter (Headcount vs. Revenue/HC, FY2026) inside the Data & Charts Drawer — showing colorblind-safe industry markers, median reference lines, Rule 3 governance banner, and CVD / Tabel / Slide PNG / CSV export buttons.",
            "LANTIP Portfolio Positioning Scatter",
            "Screenshot of the Portfolio Positioning Scatter chart inside the SWP Master Data and Visual Explorer drawer"
          ),

          h2("4.3 Feature P2 — Source-Cited Industry Outlook (2027–2029)"),
          p(
            "Ask LANTIP about the 2027–2029 outlook, regulatory shifts, technology trends, or workforce capability risks for any of our 8 mapped industries (Coal Mining, Nickel, Banking, Insurance, Petrochemical, Renewable Energy, Trading, Education)."
          ),
          bullet("Verified Approved Publishers Only: ", "LANTIP retrieves real, dated publications stored in PostgreSQL from approved global institutions: International Energy Agency (IEA), World Bank, International Monetary Fund (IMF), and OECD — complete with publication date, outlook horizon, and clickable official URLs."),
          bullet("Tied Directly to Internal BU Baselines: ", "Every outlook card automatically links macro trends to the mapped Business Units' actual FY2026* Headcount and Revenue/HC, highlighting capacity implications, fixed vs. variable workforce strategy, and top capability risks."),
          bullet("Honest Fallback When Sources Are Archived: ", "If no active verified source exists for an industry, LANTIP NEVER fabricates a forecast or URL. Instead, it switches to SCENARIO_ONLY_NO_VERIFIED_SOURCE mode and presents qualitative Base / Upside / Downside discussion scenarios."),

          h2("4.4 Feature AI Macro Forecast — Live Global Economic Data Integration (FY2027–FY2029)"),
          p(
            "LANTIP connects directly to live official global economic APIs and stores 179+ verified macroeconomic datapoints inside PostgreSQL (table global_economic_indicators) to power transparent, quantitative 2027–2029 scenario forecasting."
          ),
          h3("Official Global Economic Data Sources Connected"),
          styledTable(
            ["Publisher & API", "Indicators Synced Into PostgreSQL", "Official Portal / Reference", "Role in Forecast"],
            [
              [
                "IMF — World Economic Outlook (WEO) DataMapper API v1 (Free, Live)",
                "NGDP_RPCH (Real GDP Growth %), PCPIPCH (CPI Inflation %), LUR (Unemployment %) for Indonesia, World, China, India, USA (2020–2030 forecasts)",
                "https://www.imf.org/external/datamapper/NGDP_RPCH@WEO/IDN/WEOWORLD/CHN/IND",
                "Primary forward-looking 2027–2029 regional demand & inflation driver",
              ],
              [
                "World Bank — Open Data WDI API v2 (Free, Live)",
                "NY.GDP.MKTP.KD.ZG (GDP %), FP.CPI.TOTL.ZG (CPI %), PA.NUS.FCRF (USD/IDR FX Rate), FR.INR.LEND (Lending Interest Rate %), SL.UEM.TOTL.ZS (ILO Unemployment)",
                "https://data.worldbank.org/country/indonesia",
                "Export USD/IDR FX context (Coal/Nickel/Trading) & credit-rate context (Banking/Insurance)",
              ],
              [
                "World Bank Commodity Markets & IEA (Reference)",
                "Thermal Coal, Nickel, Brent Oil, Renewables & Critical Minerals multi-year structural trends",
                "https://hdl.handle.net/10986/45735",
                "Calibrates sector structural elasticity & cycle bounds",
              ],
            ],
            [22, 32, 24, 22]
          ),
          spacer(100),
          h3("How the AI Macro Forecast Model Works (Zero Black-Box Math)"),
          bullet("Deterministic Sector Elasticity Engine: ", "Each of the 8 industries has explicit, visible macro weights (for example, Coal Mining & Nickel weight China/India/Global GDP plus energy-transition trends; Banking & Education weight Indonesia GDP and CPI)."),
          bullet("Three Scenarios + Fan Chart: ", "Produces Base, Upside, and Downside projections for Revenue (Rp triliun), Indicative Headcount (HC), and Revenue/HC (Rp miliar/HC) across FY2027F–FY2029F, rendered as an interactive ECharts Forecast Fan Chart with a shaded confidence band."),
          bullet("Honest Backtest Accuracy (MAPE): ", "Automatically backtests the formula on historical FY2023–FY2025 data and shows the exact Mean Absolute Percentage Error (MAPE %) so staff immediately see whether a sector is steady (low MAPE) or highly cyclical (higher MAPE)."),
          bullet("Strict Governance Boundary: ", "Indicative HC ranges are scenario simulations ONLY — never automatic hiring or layoff decisions."),

          // =========================================================================
          // CHAPTER 5 — DATA & CHARTS EXPLORER DRAWER
          // =========================================================================
          h1("5. Using the \"Data & Charts\" Explorer (All 5 Tabs)", true),
          p(
            "Click the Data & Charts button in the top-right header (or press Ctrl+K on Windows / Cmd+K on Mac) to open the interactive slide-over explorer. This lets you browse all data and visuals with clicks — no typing required."
          ),
          styledTable(
            ["Tab Name", "What You Can Do Inside This Tab"],
            [
              [
                "1. Portfolio 10 BU",
                "View the 3 group headline cards (6.523 HC, Rp83,15 triliun, Rp12,75 miliar/HC) and the full 10-BU FY2026* table. Click any Business Unit row to close the drawer and automatically ask LANTIP for that BU's detailed KPI brief.",
              ],
              [
                "2. Charts (P1)",
                "Point-and-click chart builder with 5 modes: Tren 1 BU (single BU column/line/Revenue vs HC), Perbandingan 10 BU (ranked bar chart), Small Multiples 10 BU, Peta Posisi (HC vs Rev/HC Scatter), and HC Waterfall (IN–OUT). Filter by BU, metric, and year range (2020–2026) and export Slide PNG or CSV.",
              ],
              [
                "3. Industry Outlook (P2)",
                "Select any of the 8 industries to view macro signals, mapped BU baselines, capability risks, and verified IEA/World Bank/IMF/OECD links. SWP Sr Experts can also click \"Arsipkan (Uji Fallback)\" to test how LANTIP gracefully handles missing sources.",
              ],
              [
                "4. AI Forecast (IMF/WB)",
                "View live IMF WEO 2027–2029 GDP/CPI averages and World Bank USD/IDR & Lending Rate cards. Click \"Sync Live IMF & World Bank\" to pull fresh upstream macro data into PostgreSQL. Pick any BU and metric (Revenue/HC, Revenue, or Indicative HC) to render the interactive 2027–2029 Fan Chart, Model Formula, Backtest MAPE, and official source links.",
              ],
              [
                "5. PostgreSQL & Sync",
                "Check live PostgreSQL connection status, active dataset batch (PG_SWP_MASTER_2020_2026_DUMMY), HC movement row readiness, all official SWP Metric Guide governance rules from the database, and the Enterprise HRIS/ERP sync endpoint overview (POST /api/swp/sync).",
              ],
            ],
            [24, 76]
          ),

          // =========================================================================
          // CHAPTER 6 — GOVERNANCE RULES, PRIVACY & DO'S / DON'TS
          // =========================================================================
          h1("6. Governance Rules, Privacy & Staff Do's / Don'ts", true),
          p(
            "LANTIP enforces Corporate HR & Organization Effectiveness's non-negotiable SWP Metric Guide rules automatically in both its database queries and AI responses. All staff must follow these same rules when presenting LANTIP outputs to leadership."
          ),
          h2("The 4 Official SWP Metric Guide Rules + Core Safeguards"),
          styledTable(
            ["Rule / Safeguard", "What It Requires", "Why It Matters"],
            [
              ["Rule 1 — No Invented Values", "If Revenue or HC is missing (or HC = 0), never guess or interpolate a productivity figure.", "Prevents distorted ratios and division-by-zero errors in executive decks."],
              ["Rule 2 — Mandatory Provenance", "Always state Business Unit, Fiscal Year, Unit, Source, and Dataset Status (DATA DUMMY / FY2026* simulasi target).", "Ensures dummy pilot figures are never mistaken for audited corporate financials."],
              ["Rule 3 — Cross-Industry MPP Guard", "Never use cross-industry Revenue/HC comparisons (e.g., Coal Mining vs. Banking or Education) to justify headcount cuts or MPP.", "Capital-intensive mining naturally has far higher Revenue/HC than labor-intensive banking or universities."],
              ["Rule 4 — Official KPI Scope", "SWP Productivity KPI is strictly Revenue (IDR) / HC / 1e9. Business production output / HC is out of scope.", "Keeps one consistent group-wide productivity definition across diverse industries."],
              ["Zero Employee PII Privacy", "Never enter or request individual employee names, NIK, salaries, emails, or personal evaluations.", "Protects employee privacy; LANTIP operates strictly on BU-level aggregates."],
              ["Human-Owned Decisions", "All staffing, hiring, reskilling, or MPP decisions require SWP Sr Expert review and OE Division Head approval.", "AI augments analysis; qualified HR leaders remain accountable for people decisions."],
            ],
            [24, 42, 34]
          ),
          spacer(140),
          h2("Quick Do's & Don'ts for Daily Use"),
          styledTable(
            ["DO (Best Practices)", "DON'T (Avoid These Mistakes)"],
            [
              ["Use Slide PNG export so titles, sources, and DATA DUMMY labels stay attached on PowerPoint slides.", "Do NOT crop out the provenance footer or present DATA DUMMY numbers as actual corporate financials."],
              ["Compare a BU against its own multi-year history (2020–2026) or same-industry peers (e.g., BBB vs. GMR).", "Do NOT argue that Bank Milik Kita (Rp1,83M/HC) is \"underperforming\" compared to Bunga Batu Bara (Rp33,74M/HC)."],
              ["Use 2027–2029 Industry Outlook & AI Macro Forecast ranges (Base / Upside / Downside) to frame strategic discussions.", "Do NOT treat Base forecast or indicative HC ranges as an approved hiring or layoff order."],
              ["Ask follow-up questions in the same chat session so LANTIP remembers your active Business Unit.", "Do NOT paste individual employee spreadsheets, NIK, or salary lists into the chat box."],
            ],
            [50, 50]
          ),

          // =========================================================================
          // CHAPTER 7 — PROMPT CHEAT SHEET
          // =========================================================================
          h1("7. Prompt Cheat Sheet (Copy-Paste Ready)", true),
          p(
            "Copy and paste any of the prompts below directly into LANTIP's chat box (or adapt the Business Unit name and years to your needs). LANTIP understands both Bahasa Indonesia and English."
          ),
          styledTable(
            ["Goal / Task", "Copy-Paste Prompt Example", "What LANTIP Returns"],
            [
              ["Check 1 BU KPI (P0)", "Berapa productivity Bunga Batu Bara 2026?", "Exact Rp33,74 miliar/HC, Revenue Rp27,6T, 818 HC + SWP lens & provenance."],
              ["Check All 10 BUs (P0)", "Tampilkan ringkasan Headcount, Revenue, dan Revenue/HC seluruh 10 BU tahun 2026.", "Portfolio totals (6.523 HC, Rp83,15T) + breakdown across all 10 BUs."],
              ["3-Year Bar Chart (P1)", "Tampilkan chart HC Bunga Batu Bara 3 tahun terakhir.", "Interactive blue column chart (821 → 815 → 818* striped target)."],
              ["Revenue vs HC (P1)", "Tampilkan tren Revenue vs HC Nickel Permata Mandiri dari 2020 sampai 2026.", "Honest 2-Panel chart (with Index=100 & Dual Axis switchers)."],
              ["10-BU Small Multiples", "Tampilkan small multiples tren Revenue per HC seluruh 10 BU dari 2020 sampai 2026.", "10-card side-by-side trend grid with Shared vs. Own Y-axis toggle."],
              ["Portfolio Scatter", "Tampilkan peta posisi (scatter plot) Headcount vs Revenue per HC seluruh 10 BU tahun 2026 dan jelaskan implikasi Rule 3.", "Interactive industry-clustered scatter plot + median crosshairs + Rule 3 explanation."],
              ["Same-Industry Compare", "Bandingkan Revenue per HC Bunga Batu Bara dan Gerakan Mineral Resources tahun 2020–2026.", "Valid within-industry Coal Mining comparison chart."],
              ["Check HC Waterfall", "Tampilkan HC waterfall IN-OUT Bunga Batu Bara periode 2024 sampai 2026.", "Governance guard (refuses fake IN/OUT when table empty) OR reconciled bridge once synced."],
              ["Industry Outlook (P2)", "Lantip, prospek mining 2027–2029 seperti apa untuk workforce kita?", "Cited IEA & World Bank outlook card + BBB/GMR baselines + capability risks."],
              ["AI Macro Forecast", "Prediksi productivity Bunga Batu Bara 2027–2029 berdasarkan data ekonomi global IMF dan World Bank.", "2027–2029 Base/Upside/Downside fan chart + IMF/WB drivers + Backtest MAPE."],
              ["Global Macro Data", "Apa saja indikator ekonomi global IMF dan World Bank yang terhubung di LANTIP saat ini?", "Live table of Indonesia/Global/China/India GDP, CPI, USD/IDR & official URLs."],
              ["Follow-Up Drilldown", "Bagaimana kalau dibandingkan dengan tahun 2024? Apa risiko capability utamanya?", "Context-aware follow-up using the BU from your previous turn."],
            ],
            [20, 44, 36]
          ),

          // =========================================================================
          // CHAPTER 8 — TROUBLESHOOTING & ADMIN / IT QUICK REFERENCE
          // =========================================================================
          h1("8. Troubleshooting & Admin / IT Reference", true),
          h2("Common Staff Questions (FAQ)"),
          styledTable(
            ["What You See", "What It Means & What To Do"],
            [
              ["Amber banner: \"Data detail transaksi HC Movement (IN/OUT) BELUM tersedia\"", "This is normal and intentional! The pilot master database only holds annual HC snapshots. Once Corporate IT syncs aggregated IN/OUT counts into PostgreSQL via POST /api/swp/sync, the full Waterfall bridge activates automatically."],
              ["Amber badge: \"DATA DUMMY (FY2026 simulasi target)\"", "Reminds everyone that the current database contains the migrated pilot dataset. Once real HRIS/ERP data is synced with dataStatus: \"ACTUAL\", the badge updates automatically."],
              ["\"Admin API Key (Sesi Ini)\" box appears in Data & Charts", "When IT enables ADMIN_API_KEY in production, mutating actions (archiving outlook sources or triggering live IMF/World Bank sync) require the admin key. Ask your SWP Sr Expert or IT Admin. Regular chat and chart viewing never require an admin key."],
              ["\"Batas frekuensi percakapan tercapai\" (HTTP 429)", "Rate limiting (30 chat messages/min) protects the AI service from overload. Wait 15–30 seconds and send again."],
              ["Want to save a conversation for a meeting", "Click \"Export Ringkasan (.md)\" at the bottom-left of the Riwayat SWP sidebar, and use \"Slide PNG\" on any chart card."],
            ],
            [36, 64]
          ),
          spacer(140),
          h2("Quick Operations Reference for IT & SWP Admins"),
          p(
            "LANTIP runs 100% on PostgreSQL with zero Excel file dependencies. Below are the standard commands and integration endpoints for IT support:"
          ),
          styledTable(
            ["Operation", "Command / Endpoint", "Purpose"],
            [
              ["Start App Locally", "npx next dev -p 3100 (or npm run dev)", "Launches the web app (use -p 3100 if port 3000 is already occupied)."],
              ["Run SQL Migrations & Seed", "npm run db:migrate", "Applies migrations 0001–0005 idempotently to PostgreSQL and verifies all table counts."],
              ["Sync Live Global Economy", "npm run economy:sync  or  POST /api/swp/economy", "Fetches fresh IMF WEO (2020–2030) and World Bank WDI indicators into PostgreSQL."],
              ["Full DB Setup", "npm run db:setup", "Runs SQL migrations + live global economic data sync in one step."],
              ["Enterprise HRIS/ERP Sync", "POST /api/swp/sync (with Idempotency-Key)", "Idempotent JSON bulk ETL for real annual metrics and aggregated HC IN–OUT movements (automatically blocks any employee PII keys with HTTP 400)."],
              ["System Health Check", "GET /api/health", "Returns PostgreSQL driver, latency, applied migrations (0001–0005), BU count, and active Gemini model."],
              ["Run Automated QA Tests", "npm test && npm run typecheck", "Runs all 7 automated regression suites (47 tests) and strict TypeScript verification."],
              ["Regenerate This DOCX Guide", "npm run docs:generate", "Rebuilds docs/LANTIP_Staff_User_Guide_and_Workflow_Documentation.docx from scripts/generate-staff-docs.ts."],
            ],
            [24, 34, 42]
          ),
        ],
      },
    ],
  });

  const outDir = path.resolve(process.cwd(), "docs");
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, "LANTIP_Staff_User_Guide_and_Workflow_Documentation.docx");
  const buffer = await Packer.toBuffer(doc);
  fs.writeFileSync(outPath, buffer);

  console.log(`[docs:generate] Generated DOCX successfully: ${outPath} (${(buffer.byteLength / 1024).toFixed(1)} KB)`);
}

main().catch((err) => {
  console.error("[docs:generate] Failed:", err);
  process.exit(1);
});
