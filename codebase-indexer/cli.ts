import { Command } from "commander";
import { resolve } from "node:path";
import dotenv from "dotenv";
import { indexRepo, search, getIndexStatus } from "./src/index.js";
import type { IndexerConfig } from "./src/types.js";

dotenv.config();

function makeConfig(path: string, collectionName?: string): IndexerConfig {
  const voyageApiKey = process.env.VOYAGE_API_KEY;
  const qdrantUrl = process.env.QDRANT_URL;
  const qdrantApiKey = process.env.QDRANT_API_KEY;

  if (!voyageApiKey) throw new Error("VOYAGE_API_KEY not set in environment");
  if (!qdrantUrl) throw new Error("QDRANT_URL not set in environment");
  if (!qdrantApiKey) throw new Error("QDRANT_API_KEY not set in environment");

  return {
    repoPath: resolve(path),
    collectionName,
    voyageApiKey,
    qdrantUrl,
    qdrantApiKey,
  };
}

const program = new Command();

program
  .name("codebase-indexer")
  .description("Index a codebase and search it semantically")
  .version("1.0.0");

program
  .command("index")
  .description("Index a codebase (full or incremental)")
  .requiredOption("--path <path>", "Path to the repository root")
  .option("--collection <name>", "Custom collection name")
  .action(async (opts) => {
    const config = makeConfig(opts.path, opts.collection);
    await indexRepo(config);
  });

program
  .command("search")
  .description("Search the indexed codebase")
  .requiredOption("--path <path>", "Path to the repository root")
  .requiredOption("--query <query>", "Search query")
  .option("--hybrid", "Enable hybrid search (semantic + grep)", false)
  .option("--top-k <number>", "Number of results", "10")
  .option("--collection <name>", "Custom collection name")
  .action(async (opts) => {
    const config = makeConfig(opts.path, opts.collection);
    const results = await search(config, opts.query, {
      topK: parseInt(opts.topK, 10),
      hybrid: opts.hybrid,
    });

    if (results.length === 0) {
      console.log("No results found.");
      return;
    }

    console.log(`\nFound ${results.length} results:\n`);
    for (const r of results) {
      console.log(
        `--- [${r.source}] Score: ${r.score.toFixed(4)} | ${r.chunk.filePath}:${r.chunk.lineStart}-${r.chunk.lineEnd} ---`
      );
      // Show first 5 lines of content
      const preview = r.chunk.content.split("\n").slice(0, 5).join("\n");
      console.log(preview);
      console.log();
    }
  });

program
  .command("status")
  .description("Show index status")
  .requiredOption("--path <path>", "Path to the repository root")
  .option("--collection <name>", "Custom collection name")
  .action(async (opts) => {
    const config = makeConfig(opts.path, opts.collection);
    const status = await getIndexStatus(config);

    console.log(`\nIndex Status:`);
    console.log(`  Collection:   ${status.collectionName}`);
    console.log(`  Total files:  ${status.totalFiles}`);
    console.log(`  Total chunks: ${status.totalChunks}`);
    console.log(`  Last indexed: ${status.lastIndexed}`);
  });

program.parse();
