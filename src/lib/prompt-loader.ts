import fs from "node:fs";
import path from "node:path";

const promptCache = new Map<string, string>();

export const PROMPT_VERSION = "v2.0";

export function loadLantipSystemPrompt(version?: "v1" | "v2"): string {
  const requested = version ?? (process.env.LANTIP_PROMPT_VERSION === "v1" ? "v1" : "v2");
  const filename = requested === "v1" ? "lantip-system-v1.md" : "lantip-system-v2.md";

  if (process.env.NODE_ENV === "production" && promptCache.has(filename)) {
    return promptCache.get(filename)!;
  }

  const promptPath = path.resolve(process.cwd(), "prompts", filename);
  const content = fs.readFileSync(promptPath, "utf8");
  promptCache.set(filename, content);
  return content;
}
