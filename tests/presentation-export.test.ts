import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import type { AppDatabase } from "@/db";
import { POST } from "@/app/api/swp/export/route";
import { getRequestedPptSlideCount } from "@/lib/presentation";
import { createLantipTools } from "@/lib/swp-tools";

describe("PowerPoint from a chat prompt", () => {
  it("serves the same full, title-first response in PPTX and PDF with a content-based count", async () => {
    const response = {
      title: "Tinjauan tenaga kerja",
      markdown: "## Kapasitas\nKalimat pembuka dari AI.\n\n## Rekomendasi\nCatatan penutup dari AI.",
    };
    const download = (format: string) => POST(new Request("http://localhost/api/swp/export", {
      method: "POST", body: JSON.stringify({ format, response }),
    }));
    const ppt = await download("pptx");
    expect(ppt.status).toBe(200);
    expect(ppt.headers.get("content-disposition")).toContain("tinjauan-tenaga-kerja.pptx");
    const zip = await JSZip.loadAsync(await ppt.arrayBuffer());
    const slides = await Promise.all(zip.file(/^ppt\/slides\/slide\d+\.xml$/).map(f => f.async("string")));
    expect(slides).toHaveLength(2);
    expect(slides[0]).toContain(response.title);
    expect(slides[0]).not.toContain("Kalimat pembuka");
    expect(slides[1]).toContain("Kalimat pembuka dari AI.");
    expect(slides[1]).toContain("Rekomendasi");
    expect(slides[1]).toContain("Catatan penutup dari AI.");
    expect(slides.every(slide => slide.includes("CORPORATE HR"))).toBe(true);
    const pdf = await download("pdf");
    expect(pdf.status).toBe(200);
    expect(pdf.headers.get("content-disposition")).toContain("tinjauan-tenaga-kerja.pdf");
    expect(Buffer.from(await pdf.arrayBuffer()).toString("latin1")).toMatch(/\/Count 2\b/);
  });

  it.each([
    ["Buatkan saya 5 slide PPT dengan slide pertama sebagai judul dan slide kedua berisi ringkasan.", 5],
    ["Create a 7-slide PowerPoint with one chart on slide 2.", 7],
    ["PPT dengan 3 slide, masukkan grafik pada slide ke-2.", 3],
    ["Buat PPT, slide 2 berisi ringkasan.", undefined],
    ["Create 3–5 slides in PPTX.", undefined],
    ["Buatkan 5 slide PDF.", 5],
  ])("reads the total in %s", (prompt, expected) => {
    expect(getRequestedPptSlideCount(prompt)).toBe(expected);
  });

  it("rejects a mismatched plan and exports exactly five ordered slides including the title", async () => {
    const prompt = "Buatkan 5 slide PPT, slide pertama sebagai judul dan slide kedua berisi ringkasan.";
    const { preparePowerPoint } = createLantipTools({} as AppDatabase, getRequestedPptSlideCount(prompt));
    const slides = [
      { title: "Strategic Workforce Planning", body: [] },
      { title: "Ringkasan", body: ["Isi ringkasan yang diminta"] },
      { title: "Kondisi Saat Ini", body: ["Tinjau kapasitas yang tersedia"] },
      { title: "Prioritas", body: ["Petakan kebutuhan kompetensi"] },
      { title: "Langkah Berikutnya", body: ["Jadwalkan pembahasan lintas BU"] },
    ];
    const options = { toolCallId: "presentation", messages: [] };
    expect(await preparePowerPoint.execute!({ slides: slides.slice(1) }, options)).toEqual({
      error: expect.stringContaining("exactly 5 slides"),
    });

    const result = await preparePowerPoint.execute!({ slides }, options);
    expect(result).toEqual({ presentation: { slides } });
    const response = await POST(new Request("http://localhost/api/swp/export", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ format: "pptx", presentation: result.presentation }),
    }));

    expect(response.status).toBe(200);
    const zip = await JSZip.loadAsync(await response.arrayBuffer());
    const slideFiles = zip.file(/^ppt\/slides\/slide\d+\.xml$/);
    expect(slideFiles).toHaveLength(5);
    const firstSlide = await zip.file("ppt/slides/slide1.xml")!.async("string");
    expect(firstSlide.match(/<a:t>/g)).toHaveLength(1);
    expect(firstSlide).toContain(slides[0].title);
    const secondSlide = await zip.file("ppt/slides/slide2.xml")!.async("string");
    expect(secondSlide).toContain(slides[1].body[0]);
  });
});
