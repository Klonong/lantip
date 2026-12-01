import { z } from "zod";

export const MAX_PRESENTATION_SLIDES = 40;

const slideSchema = z.object({
  title: z.string().trim().min(1).max(160),
  body: z.array(z.string().trim().min(1).max(240)).max(6)
    .describe("Up to six concise paragraphs or bullet points. Use an empty array for a title-only slide."),
});

export const presentationSchema = z.object({
  slides: z.array(slideSchema).min(1).max(MAX_PRESENTATION_SLIDES)
    .describe("One entry per slide, in presentation order, including the cover if requested."),
});

export type Presentation = z.infer<typeof presentationSchema>;

export function getRequestedPptSlideCount(prompt: string): number | undefined {
  if (!/\b(?:pptx?|power[\s-]?point)\b/i.test(prompt)) return undefined;

  // Position labels ("slide 2", "slide ke-2") don't declare the deck length.
  const totals = new Set(
    [...prompt.matchAll(/\b(?:(\d+)\s*(?:[-–]|to|sampai)\s*)?(\d+)\s*[-–]?\s*slides?\b(?!\s+ke\b)/gi)]
      .filter((match) => !match[1])
      .map((match) => Number(match[2]))
  );
  return totals.size === 1 ? totals.values().next().value : undefined;
}
