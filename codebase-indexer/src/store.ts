import { QdrantClient } from "@qdrant/js-client-rest";
import type { CodeChunk, IndexedChunk } from "./types.js";

const UPSERT_BATCH_SIZE = 100;
const VECTOR_SIZE = 1024; // voyage-code-3 output dimension

export function createClient(url: string, apiKey: string): QdrantClient {
  return new QdrantClient({ url, apiKey });
}

export async function ensureCollection(
  client: QdrantClient,
  collectionName: string
): Promise<void> {
  try {
    await client.getCollection(collectionName);
  } catch {
    await client.createCollection(collectionName, {
      vectors: {
        size: VECTOR_SIZE,
        distance: "Cosine",
      },
    });
    console.log(`Created collection: ${collectionName}`);
  }
}

function chunkIdToUuid(id: string): string {
  // Use first 32 hex chars of SHA-256 to form a UUID-like string
  const hex = id.slice(0, 32);
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20, 32),
  ].join("-");
}

export async function upsertChunks(
  client: QdrantClient,
  collectionName: string,
  chunks: IndexedChunk[]
): Promise<void> {
  for (let i = 0; i < chunks.length; i += UPSERT_BATCH_SIZE) {
    const batch = chunks.slice(i, i + UPSERT_BATCH_SIZE);

    const points = batch.map((chunk) => ({
      id: chunkIdToUuid(chunk.id),
      vector: chunk.vector,
      payload: {
        filePath: chunk.filePath,
        lineStart: chunk.lineStart,
        lineEnd: chunk.lineEnd,
        content: chunk.content,
        language: chunk.language,
        chunkId: chunk.id,
      },
    }));

    await client.upsert(collectionName, { points });

    console.log(
      `Upserted batch ${Math.floor(i / UPSERT_BATCH_SIZE) + 1}/${Math.ceil(chunks.length / UPSERT_BATCH_SIZE)}`
    );
  }
}

export async function searchVectors(
  client: QdrantClient,
  collectionName: string,
  queryVector: number[],
  limit: number = 10,
  filters?: { language?: string; filePathPrefix?: string }
): Promise<Array<{ chunk: CodeChunk; score: number }>> {
  const must: any[] = [];

  if (filters?.language) {
    must.push({ key: "language", match: { value: filters.language } });
  }
  if (filters?.filePathPrefix) {
    must.push({
      key: "filePath",
      match: { text: filters.filePathPrefix },
    });
  }

  const results = await client.search(collectionName, {
    vector: queryVector,
    limit,
    with_payload: true,
    filter: must.length > 0 ? { must } : undefined,
  });

  return results.map((r) => {
    const p = r.payload as Record<string, any>;
    return {
      chunk: {
        id: p.chunkId as string,
        filePath: p.filePath as string,
        lineStart: p.lineStart as number,
        lineEnd: p.lineEnd as number,
        content: p.content as string,
        language: p.language as string,
      },
      score: r.score,
    };
  });
}

export async function deleteByFilePath(
  client: QdrantClient,
  collectionName: string,
  filePath: string
): Promise<void> {
  await client.delete(collectionName, {
    filter: {
      must: [{ key: "filePath", match: { value: filePath } }],
    },
  });
}

export async function getCollectionInfo(
  client: QdrantClient,
  collectionName: string
): Promise<{ totalChunks: number }> {
  const info = await client.getCollection(collectionName);
  return { totalChunks: info.points_count ?? 0 };
}
