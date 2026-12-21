// Fails when code compares a model's `type` with "chat" directly: chat models may omit `type`, so such a comparison
// misses them. Use isModelType(model, "chat") or getModelType(model). Checks the files the root biome lints
// (biome.json's includes) and Pi Roam's sources; a plain text check, so it costs milliseconds where a lint plugin cost
// the whole lint run's time.
// Usage: node scripts/check-model-type-comparison.mjs
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

const FILES = [
	"scripts/model-catalog-protocol.ts",
	"scripts/model-catalog-protocol.test.ts",
	"packages/*/src/**/*.ts",
	"packages/*/test/**/*.ts",
	"packages/ai/catalog/**/*.ts",
	"packages/coding-agent/examples/**/*.ts",
	"packages/agent/examples/**/*.ts",
	"apps/roam/**/*.ts",
	"apps/roam/**/*.tsx",
];
const SKIPPED = /(^|\/)(node_modules\/|test-sessions\.ts$|models\.generated\.ts$|[^/]*\.models\.ts$)/;

// `<expression>.type <op> "chat"` and `"chat" <op> <expression>.type`, either quote.
const COMPARISON = /\.type\s*(?:===|!==|==|!=)\s*(["'])chat\1|(["'])chat\2\s*(?:===|!==|==|!=)\s*[\w$.?\]\[)(]*\.type\b/;
const MESSAGE =
	"Chat models may omit type. Use isModelType(model, 'chat') or getModelType(model) instead of comparing type to 'chat'.";

// Tracked and untracked files, .gitignore respected, as biome-check.mjs lists them; a deleted tracked file left out.
const pathspecs = FILES.map((glob) => `:(glob)${glob}`);
const files = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", ...pathspecs], {
	encoding: "utf8",
})
	.split("\0")
	.filter((file) => file !== "" && !SKIPPED.test(file) && existsSync(file));

const found = [];
for (const file of files) {
	const lines = readFileSync(file, "utf8").split("\n");
	lines.forEach((line, index) => {
		if (COMPARISON.test(line)) found.push(`${file}:${index + 1}: ${line.trim()}`);
	});
}

if (found.length > 0) {
	console.error(`${MESSAGE}\n${found.join("\n")}`);
	process.exit(1);
}
