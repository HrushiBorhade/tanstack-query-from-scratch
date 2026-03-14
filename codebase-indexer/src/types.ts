export interface CodeChunk {
  id: string; // SHA-256 of content
  filePath: string; // Relative path from repo root
  lineStart: number;
  lineEnd: number;
  content: string; // Raw source text of the chunk
  language: string; // 'typescript' | 'javascript' | 'python' | etc
}

export interface IndexedChunk extends CodeChunk {
  vector: number[]; // 1024-dim float array from Voyage
}

export interface SearchResult {
  chunk: CodeChunk;
  score: number; // Cosine similarity 0–1
  source: "semantic" | "grep" | "hybrid";
}

export interface FileHash {
  filePath: string;
  hash: string; // SHA-256 of file content
}

export interface IndexState {
  fileHashes: Record<string, string>; // filePath → hash
  lastIndexed: string; // ISO timestamp
}

export interface IndexerConfig {
  repoPath: string; // Absolute path to repo root
  collectionName?: string; // Defaults to repo folder name
  voyageApiKey: string;
  qdrantUrl: string;
  qdrantApiKey: string;
}

export interface SearchOptions {
  topK?: number;
  languages?: string[];
  hybrid?: boolean;
}

export interface IndexStatus {
  totalChunks: number;
  totalFiles: number;
  lastIndexed: string;
  collectionName: string;
}
