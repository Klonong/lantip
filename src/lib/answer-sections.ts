import type { StreamTextTransform, ToolSet } from "ai";

const sectionHeader = /^\s*(?:#{1,6}\s+)?(?:\*\*)?(Next Insight|Recommendation\s*\/\s*Takeaways)\s*:?(?:\*\*)?\s*$/i;

/** Preserve the answer and fill missing sections using only this exchange. */
export function completeAnswerSections(text: string, question = ""): string {
  const parts: Record<"answer" | "insight" | "recommendation", string[]> = { answer: [], insight: [], recommendation: [] };
  let section: keyof typeof parts = "answer";
  let fence = "";
  for (const line of text.split(/\r?\n/)) {
    const marker = line.trimStart().match(/^(`{3,}|~{3,})/)?.[1];
    const header = !fence && !marker ? line.match(sectionHeader) : null;
    if (header) {
      section = header[1].toLowerCase() === "next insight" ? "insight" : "recommendation";
    } else {
      parts[section].push(line);
      if (marker && !fence) fence = marker;
      else if (marker && marker.startsWith(fence)) fence = "";
    }
  }

  const answer = parts.answer.join("\n").trimEnd();
  const english = /\b(hello|hi|please|what|which|how|can you|create|show me|the|could you|would you)\b/i.test(question || answer)
    && !/\b(saya|tolong|buatkan|apakah|buat|mau|hai|berapa|tahun|untuk|yang)\b/i.test(question || answer);
  const greeting = /^\s*(?:hello|hi|hey|halo|hai|selamat (?:pagi|siang|sore|malam))\b.{0,30}$/i.test(question.trim());
  const lines = answer.split("\n")
    .map(line => line.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "").trim())
    .filter(line => line && !/^(?:#|\||`{3,}|~{3,})/.test(line));
  const questionLine = lines.find(line => line.endsWith("?"));
  const finding = lines.find(line => /\d|meningkat|menurun|naik|turun|belum tersedia|increased|decreased|unavailable/i.test(line));
  const suggestedAction = lines.find(line => /^(?:silakan|mohon|periksa|tinjau|bandingkan|konfirmasi|tentukan|verifikasi|please|check|review|compare|confirm|verify)\b/i.test(line));
  const metric = answer.match(/\b(?:headcount|revenue|produktivitas|productivity|produksi|production|pendapatan)\b/i)?.[0];
  const insight = parts.insight.join("\n").trim() || (greeting
    ? (english ? "LANTIP can help you explore headcount, revenue and productivity." : "LANTIP dapat membantu menelaah headcount, revenue, dan produktivitas.")
    : finding || lines.find(line => !line.endsWith("?")) || (english ? "The next step depends on the scope you want to explore." : "Langkah berikutnya bergantung pada lingkup yang ingin Anda bahas."));
  const recommendation = parts.recommendation.join("\n").trim() || suggestedAction || questionLine || (greeting
    ? (english ? "Tell me which business unit, metric or period you would like to explore." : "Sebutkan unit bisnis, metrik, atau periode yang ingin Anda bahas.")
    : metric
      ? (english ? `Review the scope, period and source of ${metric} before using it for a planning decision.` : `Periksa lingkup, periode, dan sumber ${metric} sebelum menggunakannya untuk keputusan perencanaan.`)
      : (english ? "Identify the point you need to verify before making a decision." : "Tentukan poin yang perlu Anda verifikasi sebelum mengambil keputusan."));
  return [answer, "## Next Insight\n" + insight, "## Recommendation / Takeaways\n" + recommendation].filter(Boolean).join("\n\n");
}

function couldStartHeading(line: string) {
  const candidate = line.trimStart().replace(/^#{1,6}\s*/, "").replace(/^\*{1,2}/, "")
    .toLowerCase().replace(/[\s:*]/g, "");
  return ["nextinsight", "recommendation/takeaways"].some(label => label.startsWith(candidate));
}

// Stream body tokens immediately. Hold a possible heading until it is known,
// then keep the section tail so missing or reversed headings can be corrected.
export function answerSectionTransform<T extends ToolSet>(question: string, maxSteps: number): StreamTextTransform<T> {
  return () => {
    let text = "";
    let emitted = "";
    let tailStarted = false;
    let step = 0;
    let calls = 0;
    let results = 0;
    return new TransformStream({
      transform(part, controller) {
        if (part.type === "step-start") {
          step++;
          text = emitted = "";
          tailStarted = false;
          calls = results = 0;
        }
        if (part.type === "tool-call") calls++;
        if (part.type === "tool-result") results++;
        if (part.type === "text-delta") {
          text += part.textDelta;
          if (!tailStarted) {
            for (const line of text.slice(emitted.length).match(/[^\n]*\n|[^\n]+$/g) ?? []) {
              const atLineStart = !emitted || emitted.endsWith("\n");
              if (atLineStart && line.endsWith("\n") && sectionHeader.test(line)) {
                tailStarted = true;
                break;
              }
              if (atLineStart && !line.endsWith("\n") && couldStartHeading(line)) break;
              controller.enqueue({ type: "text-delta", textDelta: line });
              emitted += line;
            }
          }
          return;
        }
        if (part.type === "step-finish") {
          const moreTools = calls > 0 && calls === results && step < maxSteps;
          const final = !moreTools && !part.isContinued && part.finishReason !== "error" && part.finishReason !== "content-filter";
          const complete = final ? completeAnswerSections(text, question) : text;
          const prefix = final ? emitted.replace(/\r\n/g, "\n") : emitted;
          const tail = complete.slice(complete.startsWith(prefix) ? prefix.length : prefix.trimEnd().length);
          if (tail) controller.enqueue({ type: "text-delta", textDelta: tail });
        }
        controller.enqueue(part);
      },
    });
  };
}
