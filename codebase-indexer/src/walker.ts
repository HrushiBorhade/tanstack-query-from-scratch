import { readdir, readFile } from "node:fs/promises";
import { join, relative, extname } from "node:path";
import ignoreModule from "ignore";
const ignore = ignoreModule as unknown as () => {
  add(pattern: string): void;
  ignores(path: string): boolean;
};
type Ignore = ReturnType<typeof ignore>;

export interface WalkedFile {
  filePath: string; // Relative to repo root
  content: string;
  language: string;
}

const EXTENSION_TO_LANGUAGE: Record<string, string> = {
  ".ts": "typescript",
  ".tsx": "tsx",
  ".js": "javascript",
  ".jsx": "javascript",
  ".py": "python",
  ".go": "go",
  ".rs": "rust",
  ".md": "markdown",
  ".json": "json",
  ".yaml": "yaml",
  ".yml": "yaml",
  ".toml": "toml",
  ".sh": "bash",
  ".css": "css",
  ".html": "html",
};

const SKIP_DIRS = new Set([
  "node_modules",
  ".git",
  "dist",
  "build",
  ".next",
  ".cache",
  "__pycache__",
  ".venv",
  "venv",
  "target",
]);

const SKIP_EXTENSIONS = new Set([
  ".lock",
  ".min.js",
  ".min.css",
  ".map",
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".svg",
  ".ico",
  ".woff",
  ".woff2",
  ".ttf",
  ".eot",
  ".mp3",
  ".mp4",
  ".zip",
  ".tar",
  ".gz",
  ".wasm",
  ".pdf",
]);

async function loadGitignore(repoRoot: string): Promise<Ignore> {
  const ig = ignore();
  try {
    const content = await readFile(join(repoRoot, ".gitignore"), "utf-8");
    ig.add(content);
  } catch {
    // No .gitignore — that's fine
  }
  return ig;
}

function detectLanguage(filePath: string): string | null {
  if (filePath.endsWith(".min.js") || filePath.endsWith(".min.css")) {
    return null;
  }
  const ext = extname(filePath).toLowerCase();
  return EXTENSION_TO_LANGUAGE[ext] ?? null;
}

async function walkDir(
  dir: string,
  repoRoot: string,
  ig: Ignore,
  results: WalkedFile[]
): Promise<void> {
  const entries = await readdir(dir, { withFileTypes: true });

  for (const entry of entries) {
    const fullPath = join(dir, entry.name);
    const relPath = relative(repoRoot, fullPath);

    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      if (ig.ignores(relPath + "/")) continue;
      await walkDir(fullPath, repoRoot, ig, results);
    } else if (entry.isFile()) {
      if (ig.ignores(relPath)) continue;
      const ext = extname(entry.name).toLowerCase();
      if (SKIP_EXTENSIONS.has(ext)) continue;

      const language = detectLanguage(entry.name);
      if (!language) continue;

      try {
        const content = await readFile(fullPath, "utf-8");
        // Skip very large files (>100KB) and empty files
        if (content.length === 0 || content.length > 100_000) continue;

        results.push({ filePath: relPath, content, language });
      } catch {
        // Binary file or permission error — skip
      }
    }
  }
}

export async function walkRepo(repoRoot: string): Promise<WalkedFile[]> {
  const ig = await loadGitignore(repoRoot);
  const results: WalkedFile[] = [];
  await walkDir(repoRoot, repoRoot, ig, results);
  return results;
}
