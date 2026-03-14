import type { SearchResult } from "./types.js";

const GREP_BOOST = 0.3;

export function mergeResults(
  semanticResults: SearchResult[],
  grepResults: SearchResult[],
  topK: number = 10
): SearchResult[] {
  // Build a map keyed by filePath:lineStart for dedup
  const merged = new Map<string, SearchResult>();

  // Add semantic results first
  for (const r of semanticResults) {
    const key = `${r.chunk.filePath}:${r.chunk.lineStart}`;
    merged.set(key, r);
  }

  // Merge grep results — boost score if overlap
  for (const grepResult of grepResults) {
    const key = `${grepResult.chunk.filePath}:${grepResult.chunk.lineStart}`;

    const existing = merged.get(key);
    if (existing) {
      // Same chunk in both — hybrid with boosted score
      merged.set(key, {
        chunk: existing.chunk,
        score: existing.score * 0.7 + GREP_BOOST,
        source: "hybrid",
      });
    } else {
      merged.set(key, grepResult);
    }
  }

  // Sort by score descending, return top K
  return Array.from(merged.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, topK);
}
