import { createHash } from "node:crypto";
import type { FileHash } from "./types.js";
import type { WalkedFile } from "./walker.js";

export function hashFileContent(content: string): string {
  return createHash("sha256").update(content).digest("hex");
}

export function hashFiles(files: WalkedFile[]): FileHash[] {
  return files.map((f) => ({
    filePath: f.filePath,
    hash: hashFileContent(f.content),
  }));
}

export function buildHashMap(
  fileHashes: FileHash[]
): Record<string, string> {
  const map: Record<string, string> = {};
  for (const fh of fileHashes) {
    map[fh.filePath] = fh.hash;
  }
  return map;
}
