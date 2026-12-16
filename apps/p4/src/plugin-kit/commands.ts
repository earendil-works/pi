// The bodies of `p4 plugin check` (and, with the sources, `p4 plugin new`), which the command's `p4 plugin` dispatch
// (`src/bin.ts`) calls with its arguments: what they print and their exit code, so the dispatch only writes them out.

import { realpath } from "node:fs/promises";
import { resolve } from "node:path";
import type { Context } from "@earendil-works/chord/context";
import { type CheckFinding, checkPluginRepository } from "./check.ts";

/** What a command printed and its exit code. */
export type CommandRun = { readonly output: string; readonly code: number };

/**
 * `p4 plugin check [<folder>] [--json]`: the repository in `folder` (the working folder's by default) checked against
 * p4 `version`, one line per finding (`error  <path>: <text>`), or the findings as JSON; exit 1 on an error.
 */
export async function pluginCheckCommand(
	folder: string,
	json: boolean,
	version: string,
	context: Context,
): Promise<CommandRun> {
	const real = await realpath(resolve(folder)).catch(() => undefined);
	if (real === undefined) return { output: `p4: ${folder} is no folder\n`, code: 1 };
	const findings = await checkPluginRepository(real, version, context);
	const code = findings.some((finding) => finding.level === "error") ? 1 : 0;
	if (json) return { output: `${JSON.stringify(findings)}\n`, code };
	if (findings.length === 0) return { output: `${real}: no findings\n`, code };
	return { output: findings.map(line).join(""), code };
}

/** A finding as the command prints it: its level padded, its path, its text. */
function line({ level, path, text }: CheckFinding): string {
	return `${level.padEnd(7)} ${path}: ${text}\n`;
}
