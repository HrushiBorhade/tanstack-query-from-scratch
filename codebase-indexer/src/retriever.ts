import type { QdrantClient } from "@qdrant/js-client-rest";
import type { SearchResult } from "./types.js";
import { embedQuery } from "./embedder.js";
import { searchVectors } from "./store.js";

const MIN_SCORE_THRESHOLD = 0.3;

export async function semanticSearch(
  client: QdrantClient,
  collectionName: string,
  query: string,
  apiKey: string,
  options?: {
    topK?: number;
    languages?: string[];
  }
): Promise<SearchResult[]> {
  const queryVector = await embedQuery(query, apiKey);

  const topK = options?.topK ?? 10;

  // If language filter specified, search with it
  const languageFilter =
    options?.languages && options.languages.length === 1
      ? options.languages[0]
      : undefined;

  const rawResults = await searchVectors(
    client,
    collectionName,
    queryVector,
    topK,
    languageFilter ? { language: languageFilter } : undefined
  );

  return rawResults
    .filter((r) => r.score >= MIN_SCORE_THRESHOLD)
    .map((r) => ({
      chunk: r.chunk,
      score: r.score,
      source: "semantic" as const,
    }));
}
