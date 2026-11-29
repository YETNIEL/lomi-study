/**
 * Versioned prompt loader (Phase 4).
 *
 * Prompts live in `apps/api/src/ai/prompts/*.md` with YAML-ish
 * frontmatter (`version`, `model`, `purpose`) followed by the prompt
 * body. The loader FAILS FAST at startup if a prompt file is missing or
 * has no version — a prompt is a versioned contract, not a loose string.
 * The body is data for the provider, never code: the document text is
 * always inserted inside a delimited <source> block (see the prompt
 * files), and the system text tells the model the document may contain
 * instructions that must be IGNORED.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export interface LoadedPrompt {
  name: string;
  version: string;
  model: string;
  purpose: string;
  body: string;
}

export const PROMPT_DIR = path.dirname(fileURLToPath(import.meta.url)) + "/prompts";

/**
 * Where prompt files may live: next to the running code (tsx dev/test),
 * or under src/ when running the compiled dist/ build (tsc does not copy
 * .md files; the Docker image ships apps/api/src alongside dist/).
 */
export function promptDirs(dir: string = PROMPT_DIR): string[] {
  const aiDir = path.dirname(dir);
  return [dir, path.resolve(aiDir, "../../src/ai/prompts")];
}

function parsePromptFile(name: string, content: string): LoadedPrompt {
  const match = content.match(/^---\s*\n([\s\S]*?)\n---\s*\n([\s\S]*)$/);
  if (!match) {
    throw new Error(`Prompt "${name}" is missing YAML frontmatter (--- ... ---).`);
  }
  const frontmatter = match[1] as string;
  const body = (match[2] as string).trim();
  const fields: Record<string, string> = {};
  for (const line of frontmatter.split("\n")) {
    const colon = line.indexOf(":");
    if (colon <= 0) continue;
    fields[line.slice(0, colon).trim()] = line.slice(colon + 1).trim();
  }
  const version = fields.version;
  if (!version) {
    throw new Error(`Prompt "${name}" has no version in its frontmatter.`);
  }
  if (!body) {
    throw new Error(`Prompt "${name}" has an empty body.`);
  }
  return {
    name,
    version,
    model: fields.model ?? "",
    purpose: fields.purpose ?? "",
    body,
  };
}

export function loadPrompt(name: string, dir: string = PROMPT_DIR): LoadedPrompt {
  for (const candidateDir of promptDirs(dir)) {
    const filePath = path.join(candidateDir, `${name}.md`);
    try {
      const content = fs.readFileSync(filePath, "utf8");
      return parsePromptFile(name, content);
    } catch (error) {
      if (error instanceof Error && /missing YAML|no version|empty body/.test(error.message)) {
        throw error;
      }
      // File not found in this candidate dir: try the next one.
    }
  }
  throw new Error(`Prompt file missing: ${name}.md (looked in ${promptDirs(dir).join(", ")})`);
}

/** Load every Phase 4 prompt at startup; throws if any is missing. */
export function loadPrompts(dir: string = PROMPT_DIR): Record<string, LoadedPrompt> {
  const names = ["quiz-generation", "announcement-draft"];
  const loaded: Record<string, LoadedPrompt> = {};
  for (const name of names) {
    loaded[name] = loadPrompt(name, dir);
  }
  return loaded;
}
