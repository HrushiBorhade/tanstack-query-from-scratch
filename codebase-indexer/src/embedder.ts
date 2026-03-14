import type { CodeChunk, IndexedChunk } from "./types.js";

const VOYAGE_API_URL = "https://api.voyageai.com/v1/embeddings";
const BATCH_SIZE = 64;
const BATCH_DELAY_MS = 200;
const MAX_RETRIES = 3;

async function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function embedBatch(
  texts: string[],
  inputType: "document" | "query",
  apiKey: string
): Promise<number[][]> {
  let lastError: Error | null = null;

  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    try {
      const response = await fetch(VOYAGE_API_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: "voyage-code-3",
          input: texts,
          input_type: inputType,
        }),
      });

      if (response.status === 429) {
        const waitTime = Math.pow(2, attempt + 1) * 1000; // 2s, 4s, 8s
        console.warn(
          `Rate limited, retrying in ${waitTime / 1000}s (attempt ${attempt + 1}/${MAX_RETRIES})`
        );
        await sleep(waitTime);
        continue;
      }

      if (!response.ok) {
        const body = await response.text();
        throw new Error(`Voyage API error ${response.status}: ${body}`);
      }

      const data = (await response.json()) as {
        data: Array<{ embedding: number[] }>;
      };
      return data.data.map((d) => d.embedding);
    } catch (err) {
      lastError = err as Error;
      if (attempt < MAX_RETRIES - 1) {
        const waitTime = Math.pow(2, attempt + 1) * 1000;
        await sleep(waitTime);
      }
    }
  }

  throw lastError ?? new Error("Failed to embed batch after retries");
}

export async function embedChunks(
  chunks: CodeChunk[],
  apiKey: string
): Promise<IndexedChunk[]> {
  const results: IndexedChunk[] = [];

  for (let i = 0; i < chunks.length; i += BATCH_SIZE) {
    const batch = chunks.slice(i, i + BATCH_SIZE);
    const texts = batch.map((c) => c.content);

    console.log(
      `Embedding batch ${Math.floor(i / BATCH_SIZE) + 1}/${Math.ceil(chunks.length / BATCH_SIZE)} (${batch.length} chunks)`
    );

    const vectors = await embedBatch(texts, "document", apiKey);

    for (let j = 0; j < batch.length; j++) {
      results.push({ ...batch[j], vector: vectors[j] });
    }

    // Delay between batches to respect rate limits
    if (i + BATCH_SIZE < chunks.length) {
      await sleep(BATCH_DELAY_MS);
    }
  }

  return results;
}

export async function embedQuery(
  query: string,
  apiKey: string
): Promise<number[]> {
  const vectors = await embedBatch([query], "query", apiKey);
  return vectors[0];
}
