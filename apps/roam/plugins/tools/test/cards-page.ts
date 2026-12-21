// The coding tools' cards' page tests' calls: the calls each case writes (failing ones, a picture's read, commands, an
// edit and a write), as Durable writes them, through the steps view's helpers (`test/steps-page.ts`).

import { type Diagnostic, png, type Written } from "../../../test/steps-page.ts";

/** Durable's error for a missing file, as the local environment throws it. */
export function noSuchFile(path: string): Diagnostic {
	return {
		severity: "error",
		code: "tool_error",
		message: `ENOENT: no such file or directory, open '/home/kim/webshop/${path}'`,
	};
}

/** bash's diagnostic for a nonzero exit. */
export function exited(code: number): Diagnostic {
	return { severity: "error", code: "exit_code", message: `Command exited with code ${code}` };
}

/** A build's failing output: 38 lines, its error near the end. */
export const BUILD_OUTPUT = [
	"> webshop@2.3.1 build",
	"> node scripts/build.mjs",
	"",
	...Array.from({ length: 28 }, (_, index) => `  bundling src/components/Component${index + 1}.tsx`),
	"node:fs:624",
	"    return binding.readFileUtf8(path, stringToFlags(options.flag));",
	"Error: ENOENT: no such file or directory, open '/home/kim/webshop/scripts/theme.css'",
	"    at readFileSync (node:fs:624:20)",
	"    at file:///home/kim/webshop/scripts/build.mjs:4:15",
	"  code: 'ENOENT',",
	"Node.js v26.11.1",
].join("\n");

/** Three calls failing: a read of a file that isn't there, an edit whose text didn't match, a script that isn't there. */
export const FAILING: readonly Written[] = [
	{
		tool: "read",
		args: { path: "server/secrets.json" },
		result: "",
		isError: true,
		diagnostics: [noSuchFile("server/secrets.json")],
		durationMs: 12,
	},
	{
		tool: "edit",
		args: { path: "package.json", edits: [{ oldText: '"version": "9.9.9"', newText: '"version": "2.3.2"' }] },
		result: "",
		isError: true,
		diagnostics: [
			{
				severity: "error",
				code: "tool_error",
				message:
					"Could not find the exact text in package.json. The old text must match exactly including all whitespace and newlines.",
			},
		],
		durationMs: 8,
	},
	{
		tool: "bash",
		args: { command: "./deploy.sh --dry-run" },
		result: "/bin/bash: line 1: ./deploy.sh: No such file or directory\n",
		isError: true,
		diagnostics: [exited(127)],
		durationMs: 240,
	},
];

/** A read of a picture: the image, and Durable's note on it. */
export function imageRead(): Written {
	return {
		tool: "read",
		args: { path: "public/logo.png" },
		result: "",
		image: png(192, 128),
		diagnostics: [{ severity: "info", code: "image", message: "Read image file [image/png]." }],
		durationMs: 20,
	};
}

/**
 * A failing build's command (its output's 38 lines), a listing whose 400 lines were spilled to a file, and an upload that
 * timed out after its first lines.
 */
export const COMMANDS: readonly Written[] = [
	{
		tool: "bash",
		args: { command: "npm run build 2>&1 | tail -40" },
		result: BUILD_OUTPUT,
		isError: true,
		diagnostics: [exited(1)],
		durationMs: 2300,
	},
	{
		tool: "bash",
		args: { command: 'for i in $(seq 1 400); do echo "src/components/generated/Component$i.tsx"; done' },
		result: Array.from({ length: 400 }, (_, index) => `src/components/generated/Component${index + 1}.tsx`).join(
			"\n",
		),
		diagnostics: [{ severity: "info", code: "full_output", message: "Full output: /tmp/pi-bash-1a2b3c.log" }],
		durationMs: 61,
	},
	{
		tool: "bash",
		args: { command: "./upload.sh", timeout: 30 },
		result: "uploading dist/app.js\nuploading dist/app.css\n",
		isError: true,
		diagnostics: [{ severity: "error", code: "tool_error", message: "Command timed out after 30 seconds" }],
		durationMs: 30_012,
	},
];

/** Durable's display diff of the edit below (`details.diff`): line numbers, four lines of context. */
export const EDIT_DIFF = [
	'  1 import { readFileSync } from "node:fs";',
	'  2 import { build } from "esbuild";',
	"  3 ",
	'- 4 const theme = readFileSync(new URL("./theme.css", import.meta.url), "utf8");',
	'+ 4 const theme = readFileSync(new URL("../src/ui/theme.css", import.meta.url), "utf8");',
	"  5 ",
	'  6 await build({ entryPoints: ["src/main.tsx"], bundle: true });',
].join("\n");

/** An edit that fixed an import (its details' diff) and a write of a new file. */
export const CHANGES: readonly Written[] = [
	{
		tool: "edit",
		args: {
			path: "scripts/build.mjs",
			edits: [{ oldText: 'new URL("./theme.css"', newText: 'new URL("../src/ui/theme.css"' }],
		},
		result: "Successfully replaced 1 block(s) in scripts/build.mjs.",
		details: { diff: EDIT_DIFF, patch: "", firstChangedLine: 4 },
		durationMs: 9,
	},
	{
		tool: "write",
		args: {
			path: "src/ui/tokens.ts",
			content: [
				"// The webshop's design tokens.",
				"export const tokens = {",
				'\tbrand: "#6b4cd6",',
				'\tsurface: "#ffffff",',
				'\ttext: "#1d1b26",',
				"\tradius: 8,",
				"};",
			].join("\n"),
		},
		result: "Successfully wrote to src/ui/tokens.ts",
		durationMs: 4,
	},
];
