import { z } from "zod";
import type { SwpChartSpec } from "@/lib/types";
import {
  buildExportFilename,
  generatePdfBuffer,
  generatePresentationPptx,
  generatePptxBuffer,
} from "@/lib/slide-export";
import { presentationSchema } from "@/lib/presentation";
import {
  checkRateLimit,
  getClientIdentifier,
  getCorrelationId,
  jsonErrorResponse,
} from "@/lib/api-guard";
import { logStructured } from "@/lib/logger";

export const runtime = "nodejs";
export const maxDuration = 30;

const chartExportRequestSchema = z.object({
  format: z.enum(["pptx", "pdf"]),
  deckMode: z.enum(["single_slide", "executive_deck"]).optional(),
  spec: z
    .object({
      id: z.string().min(1).optional().default("swp-chart"),
      kind: z.string().min(1),
      title: z.string().min(1),
      subtitle: z.string().optional().default(""),
      xAxisLabels: z.array(z.string()).optional().default([]),
      yAxisLabel: z.string().optional().default(""),
      unit: z.string().optional().default(""),
      series: z.array(z.unknown()).optional().default([]),
      provenance: z
        .object({
          businessUnits: z.array(z.string()).optional().default([]),
          industries: z.array(z.string()).optional().default([]),
          period: z.string().optional().default("-"),
          unit: z.string().optional().default(""),
          source: z.string().optional().default("PostgreSQL SWP Master"),
          denominator: z.string().optional().default("HC annual snapshot"),
          datasetStatus: z.string().optional().default("DATA DUMMY"),
          hasTargetSimulation: z.boolean().optional().default(false),
          caveats: z.array(z.string()).optional().default([]),
        })
        .passthrough()
        .optional()
        .default({
          businessUnits: [],
          industries: [],
          period: "-",
          unit: "",
          source: "PostgreSQL SWP Master",
          denominator: "HC annual snapshot",
          datasetStatus: "DATA DUMMY",
          hasTargetSimulation: false,
          caveats: [],
        }),
      notes: z.array(z.string()).optional().default([]),
      tableRows: z.array(z.record(z.unknown())).optional().default([]),
      tableColumns: z
        .array(z.object({ key: z.string(), label: z.string() }))
        .optional()
        .default([]),
    })
    .passthrough(),
  chartImages: z.record(z.string().max(8_000_000)).optional(),
});

const exportRequestSchema = z.union([
  z.object({ format: z.literal("pptx"), presentation: presentationSchema }),
  chartExportRequestSchema,
]);

export async function POST(req: Request) {
  const correlationId = getCorrelationId(req);

  try {
    const rate = checkRateLimit(`export:${getClientIdentifier(req)}`, {
      limit: 40,
      windowMs: 60_000,
    });
    if (!rate.allowed) {
      return jsonErrorResponse({
        code: "RATE_LIMITED",
        message: "Batas export slide tercapai. Silakan coba lagi sebentar.",
        status: 429,
        correlationId,
        headers: rate.headers,
      });
    }

    let rawBody: unknown;
    try {
      rawBody = await req.json();
    } catch {
      return jsonErrorResponse({
        code: "INVALID_JSON",
        message: "Payload export harus berupa JSON yang valid.",
        status: 400,
        correlationId,
        headers: rate.headers,
      });
    }

    const parsed = exportRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return jsonErrorResponse({
        code: "INVALID_EXPORT_REQUEST",
        message: "Format atau isi slide untuk export tidak valid.",
        status: 400,
        correlationId,
        details: parsed.error.flatten(),
        headers: rate.headers,
      });
    }

    const { format } = parsed.data;
    let filename: string;
    let buffer: Buffer;
    let exportDetails: Record<string, unknown>;
    if ("presentation" in parsed.data) {
      const { presentation } = parsed.data;
      filename = buildExportFilename({ title: presentation.slides[0].title }, format);
      buffer = await generatePresentationPptx(presentation);
      exportDetails = { slideCount: presentation.slides.length };
    } else {
      const { chartImages, deckMode } = parsed.data;
      const spec = parsed.data.spec as unknown as SwpChartSpec;
      const resolvedDeckMode = deckMode ?? spec.preferredDeckMode ?? "single_slide";
      filename = buildExportFilename(spec, format, resolvedDeckMode);
      buffer = format === "pptx"
        ? await generatePptxBuffer(spec, chartImages, { deckMode: resolvedDeckMode })
        : await generatePdfBuffer(spec, chartImages, { deckMode: resolvedDeckMode });
      exportDetails = { deckMode: resolvedDeckMode, chartKind: spec.kind };
    }

    const contentType =
      format === "pptx"
        ? "application/vnd.openxmlformats-officedocument.presentationml.presentation"
        : "application/pdf";

    logStructured("info", "swp_slide_exported", {
      correlationId,
      format,
      ...exportDetails,
      bytes: buffer.length,
    });

    return new Response(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Content-Length": String(buffer.length),
        "Cache-Control": "no-store",
        "X-Correlation-ID": correlationId,
        ...rate.headers,
      },
    });
  } catch (err) {
    logStructured("error", "swp_slide_export_failed", {
      correlationId,
      error: err instanceof Error ? err.message : String(err),
    });
    return jsonErrorResponse({
      code: "EXPORT_INTERNAL_ERROR",
      message: err instanceof Error ? err.message : "Gagal mengekspor slide PPT/PDF.",
      status: 500,
      correlationId,
    });
  }
}
