import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import type { CodeChunk } from "./types.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

// Tree-sitter node types to extract per language
const AST_NODE_TYPES: Record<string, string[]> = {
  typescript: [
    "function_declaration",
    "arrow_function",
    "method_definition",
    "class_declaration",
    "interface_declaration",
    "type_alias_declaration",
    "export_statement",
  ],
  tsx: [
    "function_declaration",
    "arrow_function",
    "method_definition",
    "class_declaration",
    "interface_declaration",
    "type_alias_declaration",
    "export_statement",
  ],
  javascript: [
    "function_declaration",
    "arrow_function",
    "method_definition",
    "class_declaration",
    "export_statement",
  ],
  python: [
    "function_definition",
    "class_definition",
    "decorated_definition",
  ],
  go: ["function_declaration", "method_declaration", "type_declaration"],
  rust: [
    "function_item",
    "impl_item",
    "struct_item",
    "enum_item",
    "trait_item",
  ],
};

// Languages that support AST chunking
const AST_LANGUAGES = new Set(Object.keys(AST_NODE_TYPES));

// Max chars per chunk (~400 tokens)
const MAX_CHUNK_CHARS = 1500;
const MIN_CHUNK_LINES = 3;

// Sliding window config for fallback
const WINDOW_LINES = 60;
const OVERLAP_LINES = 15;

let treeSitterInit: any = null;

async function getParser(language: string) {
  const TreeSitter = (await import("web-tree-sitter")).default;

  if (!treeSitterInit) {
    const wasmPath = join(
      __dirname,
      "..",
      "node_modules",
      "web-tree-sitter",
      "tree-sitter.wasm"
    );
    await TreeSitter.init({
      locateFile: () => wasmPath,
    });
    treeSitterInit = TreeSitter;
  }

  const parser = new TreeSitter();
  const grammarPath = join(
    __dirname,
    "..",
    "node_modules",
    "tree-sitter-wasms",
    "out",
    `tree-sitter-${language}.wasm`
  );

  try {
    const lang = await TreeSitter.Language.load(grammarPath);
    parser.setLanguage(lang);
    return parser;
  } catch {
    return null;
  }
}

function sha256(content: string): string {
  return createHash("sha256").update(content).digest("hex");
}

function collectNodes(
  node: any,
  targetTypes: string[],
  collected: any[]
): void {
  if (targetTypes.includes(node.type)) {
    collected.push(node);
    return; // Don't recurse into matched nodes (e.g. don't extract methods from classes separately if class is matched)
  }
  for (let i = 0; i < node.childCount; i++) {
    collectNodes(node.child(i), targetTypes, collected);
  }
}

function splitLargeChunk(
  content: string,
  filePath: string,
  language: string,
  baseLineStart: number
): CodeChunk[] {
  const lines = content.split("\n");
  const chunks: CodeChunk[] = [];

  for (let i = 0; i < lines.length; i += WINDOW_LINES - OVERLAP_LINES) {
    const slice = lines.slice(i, i + WINDOW_LINES);
    const chunkContent = slice.join("\n");
    if (slice.length < MIN_CHUNK_LINES) break;

    chunks.push({
      id: sha256(chunkContent),
      filePath,
      lineStart: baseLineStart + i,
      lineEnd: baseLineStart + i + slice.length - 1,
      content: chunkContent,
      language,
    });
  }

  return chunks;
}

function slidingWindowChunk(
  content: string,
  filePath: string,
  language: string
): CodeChunk[] {
  const lines = content.split("\n");
  const chunks: CodeChunk[] = [];

  for (let i = 0; i < lines.length; i += WINDOW_LINES - OVERLAP_LINES) {
    const slice = lines.slice(i, i + WINDOW_LINES);
    const chunkContent = slice.join("\n");
    if (slice.length < MIN_CHUNK_LINES) break;

    chunks.push({
      id: sha256(chunkContent),
      filePath,
      lineStart: i + 1,
      lineEnd: i + slice.length,
      content: chunkContent,
      language,
    });
  }

  return chunks;
}

export async function chunkFile(
  content: string,
  filePath: string,
  language: string
): Promise<CodeChunk[]> {
  // Fallback: sliding window for non-AST languages
  if (!AST_LANGUAGES.has(language)) {
    return slidingWindowChunk(content, filePath, language);
  }

  const parser = await getParser(language);
  if (!parser) {
    return slidingWindowChunk(content, filePath, language);
  }

  const tree = parser.parse(content);
  const targetTypes = AST_NODE_TYPES[language];
  const nodes: any[] = [];
  collectNodes(tree.rootNode, targetTypes, nodes);

  // If AST found nothing useful, fall back
  if (nodes.length === 0) {
    return slidingWindowChunk(content, filePath, language);
  }

  const chunks: CodeChunk[] = [];
  const lines = content.split("\n");

  for (const node of nodes) {
    const lineStart = node.startPosition.row;
    const lineEnd = node.endPosition.row;
    const chunkLines = lines.slice(lineStart, lineEnd + 1);
    const chunkContent = chunkLines.join("\n");

    // Skip tiny chunks
    if (chunkLines.length < MIN_CHUNK_LINES) continue;

    // Split oversized chunks
    if (chunkContent.length > MAX_CHUNK_CHARS) {
      chunks.push(
        ...splitLargeChunk(chunkContent, filePath, language, lineStart + 1)
      );
    } else {
      chunks.push({
        id: sha256(chunkContent),
        filePath,
        lineStart: lineStart + 1, // 1-indexed
        lineEnd: lineEnd + 1,
        content: chunkContent,
        language,
      });
    }
  }

  return chunks;
}

export async function chunkFiles(
  files: Array<{ filePath: string; content: string; language: string }>
): Promise<CodeChunk[]> {
  const allChunks: CodeChunk[] = [];
  for (const file of files) {
    const chunks = await chunkFile(file.content, file.filePath, file.language);
    allChunks.push(...chunks);
  }
  return allChunks;
}
