import { basename } from "node:path";
import type {
  IndexerConfig,
  SearchResult,
  SearchOptions,
  IndexStatus,
} from "./types.js";
import { walkRepo } from "./walker.js";
import { chunkFiles } from "./chunker.js";
import { embedChunks } from "./embedder.js";
import {
  createClient,
  ensureCollection,
  upsertChunks,
  deleteByFilePath,
  getCollectionInfo,
} from "./store.js";
import { semanticSearch } from "./retriever.js";
import { grepSearch } from "./grep.js";
import { mergeResults } from "./hybrid.js";
import { hashFiles, buildHashMap } from "./hasher.js";
import { loadState, saveState, diffHashes } from "./incrementer.js";

export type {
  IndexerConfig,
  SearchResult,
  SearchOptions,
  IndexStatus,
} from "./types.js";
export type { CodeChunk, IndexedChunk, FileHash, IndexState } from "./types.js";

function getCollectionName(config: IndexerConfig): string {
  return config.collectionName ?? basename(config.repoPath);
}

export async function indexRepo(config: IndexerConfig): Promise<void> {
  const collectionName = getCollectionName(config);
  const client = createClient(config.qdrantUrl, config.qdrantApiKey);

  console.log(`Walking repo: ${config.repoPath}`);
  const files = await walkRepo(config.repoPath);
  console.log(`Found ${files.length} files`);

  // Hash all files
  const fileHashes = hashFiles(files);
  const currentHashMap = buildHashMap(fileHashes);

  // Check for existing state (incremental mode)
  const previousState = await loadState(config.repoPath);

  let filesToProcess = files;

  if (previousState) {
    const diff = diffHashes(currentHashMap, previousState.fileHashes);
    const changedPaths = new Set([...diff.added, ...diff.modified]);

    console.log(
      `Incremental: ${diff.added.length} added, ${diff.modified.length} modified, ${diff.deleted.length} deleted`
    );

    // Delete vectors for modified and deleted files
    for (const filePath of [...diff.modified, ...diff.deleted]) {
      await deleteByFilePath(client, collectionName, filePath);
    }

    if (changedPaths.size === 0 && diff.deleted.length === 0) {
      console.log("No changes detected — index is up to date");
      return;
    }

    // Only process changed files
    filesToProcess = files.filter((f) => changedPaths.has(f.filePath));
  }

  await ensureCollection(client, collectionName);

  if (filesToProcess.length > 0) {
    console.log(`Chunking ${filesToProcess.length} files...`);
    const chunks = await chunkFiles(filesToProcess);
    console.log(`Created ${chunks.length} chunks`);

    console.log("Embedding chunks...");
    const indexedChunks = await embedChunks(chunks, config.voyageApiKey);
    console.log(`Embedded ${indexedChunks.length} chunks (${indexedChunks[0]?.vector.length}-dim vectors)`);

    console.log("Upserting to Qdrant...");
    await upsertChunks(client, collectionName, indexedChunks);
  }

  // Save state
  await saveState(config.repoPath, {
    fileHashes: currentHashMap,
    lastIndexed: new Date().toISOString(),
  });

  console.log("Indexing complete!");
}

export async function search(
  config: IndexerConfig,
  query: string,
  options?: SearchOptions
): Promise<SearchResult[]> {
  const collectionName = getCollectionName(config);
  const client = createClient(config.qdrantUrl, config.qdrantApiKey);
  const topK = options?.topK ?? 10;

  // Semantic search
  const semanticResults = await semanticSearch(
    client,
    collectionName,
    query,
    config.voyageApiKey,
    { topK, languages: options?.languages }
  );

  if (!options?.hybrid) {
    return semanticResults;
  }

  // Hybrid: also run grep
  const grepResults = await grepSearch(config.repoPath, query, topK);
  return mergeResults(semanticResults, grepResults, topK);
}

export async function getIndexStatus(
  config: IndexerConfig
): Promise<IndexStatus> {
  const collectionName = getCollectionName(config);
  const client = createClient(config.qdrantUrl, config.qdrantApiKey);

  const state = await loadState(config.repoPath);
  const info = await getCollectionInfo(client, collectionName);

  return {
    totalChunks: info.totalChunks,
    totalFiles: state ? Object.keys(state.fileHashes).length : 0,
    lastIndexed: state?.lastIndexed ?? "never",
    collectionName,
  };
}
