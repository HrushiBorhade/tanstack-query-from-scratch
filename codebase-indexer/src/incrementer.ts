import { readFile, writeFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import type { IndexState } from "./types.js";

const STATE_DIR = ".codebase-index";
const STATE_FILE = "state.json";

export interface FileDiff {
  added: string[]; // New files to index
  modified: string[]; // Changed files to re-index
  deleted: string[]; // Removed files to delete from store
}

export async function loadState(
  repoRoot: string
): Promise<IndexState | null> {
  try {
    const statePath = join(repoRoot, STATE_DIR, STATE_FILE);
    const raw = await readFile(statePath, "utf-8");
    return JSON.parse(raw) as IndexState;
  } catch {
    return null;
  }
}

export async function saveState(
  repoRoot: string,
  state: IndexState
): Promise<void> {
  const dirPath = join(repoRoot, STATE_DIR);
  await mkdir(dirPath, { recursive: true });
  const statePath = join(dirPath, STATE_FILE);
  await writeFile(statePath, JSON.stringify(state, null, 2));
}

export function diffHashes(
  currentHashes: Record<string, string>,
  previousHashes: Record<string, string>
): FileDiff {
  const added: string[] = [];
  const modified: string[] = [];
  const deleted: string[] = [];

  // Check current files against previous state
  for (const [filePath, hash] of Object.entries(currentHashes)) {
    if (!(filePath in previousHashes)) {
      added.push(filePath);
    } else if (previousHashes[filePath] !== hash) {
      modified.push(filePath);
    }
  }

  // Check for deleted files
  for (const filePath of Object.keys(previousHashes)) {
    if (!(filePath in currentHashes)) {
      deleted.push(filePath);
    }
  }

  return { added, modified, deleted };
}
