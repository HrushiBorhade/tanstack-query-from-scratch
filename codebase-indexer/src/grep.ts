import { execa } from "execa";
import type { SearchResult } from "./types.js";
import { createHash } from "node:crypto";

interface RgMatch {
  type: "match";
  data: {
    path: { text: string };
    line_number: number;
    lines: { text: string };
    submatches: Array<{ match: { text: string }; start: number; end: number }>;
  };
}

export async function grepSearch(
  repoRoot: string,
  query: string,
  maxResults: number = 10
): Promise<SearchResult[]> {
  try {
    const { stdout } = await execa("rg", [
      "--json",
      "--max-count",
      "5",
      "--max-filesize",
      "100K",
      "-i", // case insensitive
      query,
      repoRoot,
    ]);

    const lines = stdout.split("\n").filter(Boolean);
    const matchesByFile = new Map<
      string,
      Array<{ lineNumber: number; text: string }>
    >();

    for (const line of lines) {
      try {
        const parsed = JSON.parse(line) as RgMatch;
        if (parsed.type !== "match") continue;

        const filePath = parsed.data.path.text;
        const existing = matchesByFile.get(filePath) ?? [];
        existing.push({
          lineNumber: parsed.data.line_number,
          text: parsed.data.lines.text.trimEnd(),
        });
        matchesByFile.set(filePath, existing);
      } catch {
        // Skip unparseable lines
      }
    }

    const results: SearchResult[] = [];

    for (const [filePath, matches] of matchesByFile) {
      if (results.length >= maxResults) break;

      // Create a chunk from the matches in this file
      const relativePath = filePath.startsWith(repoRoot)
        ? filePath.slice(repoRoot.length + 1)
        : filePath;

      const content = matches.map((m) => m.text).join("\n");
      const lineStart = Math.min(...matches.map((m) => m.lineNumber));
      const lineEnd = Math.max(...matches.map((m) => m.lineNumber));

      results.push({
        chunk: {
          id: createHash("sha256").update(content).digest("hex"),
          filePath: relativePath,
          lineStart,
          lineEnd,
          content,
          language: detectLanguageFromPath(relativePath),
        },
        score: 1.0, // Exact match = max confidence
        source: "grep",
      });
    }

    return results;
  } catch (err: any) {
    if (err.code === "ENOENT") {
      console.warn(
        "ripgrep (rg) not found — grep search disabled. Install with: apt install ripgrep"
      );
      return [];
    }
    // rg returns exit code 1 when no matches found
    if (err.exitCode === 1) {
      return [];
    }
    throw err;
  }
}

function detectLanguageFromPath(filePath: string): string {
  const ext = filePath.split(".").pop()?.toLowerCase() ?? "";
  const map: Record<string, string> = {
    ts: "typescript",
    tsx: "tsx",
    js: "javascript",
    jsx: "javascript",
    py: "python",
    go: "go",
    rs: "rust",
    md: "markdown",
  };
  return map[ext] ?? "unknown";
}
