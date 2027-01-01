/**
 * A bounded repository overview for the planner.
 *
 * The planner should not spend tool rounds walking a repository. This gathers
 * the tracked file list and a few top-level documents, capped so the prompt
 * stays small.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { execCommand } from "../exec.ts";

const GIT_TIMEOUT_MS = 30_000;
const OVERVIEW_FILES = ["package.json", "README.md", "AGENTS.md"];
const MAX_OVERVIEW_CHARS = 12_000;

export interface RepositoryOverviewOptions {
	maxFiles?: number;
	maxDocumentBytes?: number;
}

/** Build a compact overview: tracked files plus selected top-level documents. */
export async function buildRepositoryOverview(
	repoRoot: string,
	options: RepositoryOverviewOptions = {},
): Promise<string> {
	const maxFiles = options.maxFiles ?? 300;
	const maxDocumentBytes = options.maxDocumentBytes ?? 4_000;
	const result = await execCommand("git", ["ls-files"], repoRoot, { timeout: GIT_TIMEOUT_MS });
	if (result.code !== 0) {
		return "Repository overview unavailable: git ls-files failed.";
	}
	const files = result.stdout
		.split("\n")
		.map((line) => line.trim())
		.filter((line) => line !== "");
	const shown = files.slice(0, maxFiles);
	const header =
		files.length > shown.length
			? `Tracked files (${files.length}, first ${shown.length}):`
			: `Tracked files (${files.length}):`;

	const parts = [header, ...shown];
	for (const name of OVERVIEW_FILES) {
		if (!files.includes(name)) continue;
		try {
			const text = readFileSync(join(repoRoot, name), "utf8").slice(0, maxDocumentBytes);
			parts.push("", `--- ${name} ---`, text);
		} catch {
			// A tracked file can be missing after a checkout change; skip it.
		}
	}

	const overview = parts.join("\n");
	return overview.length > MAX_OVERVIEW_CHARS ? `${overview.slice(0, MAX_OVERVIEW_CHARS)}\n...(truncated)` : overview;
}
