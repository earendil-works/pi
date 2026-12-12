// The coding tools' cards' page tests' helpers: calls of read, write, edit and bash written into Deploy fix's main
// conversation as Durable writes them (their own output, their diagnostics rendered after it, an image, the edit's
// diff, the time taken), the run's line pressed to show them in the steps view, a step opened; the calls each case
// writes, and a small PNG.

import { deflateSync } from "node:zlib";
import { BACKGROUND_CONTEXT as context, type JsonObject, type JsonValue } from "@earendil-works/p4/v1";
import type { OpenedPage } from "@earendil-works/p4/v1/testing";
import type { CodingWorld } from "../../../test/coding-world.ts";
import { TranscriptAnswer } from "../../../test/plugins/transcript-answer/contract.ts";

/** A diagnostic as Durable records it. */
export type Diagnostic = {
	readonly severity: "info" | "warn" | "error";
	readonly message: string;
	readonly code?: string;
};

/** A finished call: its tool and arguments, its own output, and how it ended. */
export type Written = {
	readonly tool: string;
	readonly args: JsonObject;
	readonly result: string;
	readonly isError?: true;
	readonly details?: JsonValue;
	readonly image?: string;
	readonly diagnostics?: readonly Diagnostic[];
	readonly durationMs?: number;
};

/** Writes `calls` into Deploy fix's main conversation, then the turn's `answer`. */
export function write(w: CodingWorld, calls: readonly Written[], answer: string): Promise<void> {
	return w.page.server.host.root(async (ctx) => {
		const writer = await ctx.get(TranscriptAnswer, { session: w.deployFix });
		for (const call of calls)
			await writer.call(
				{
					tool: call.tool,
					what: "",
					result: call.result,
					args: JSON.stringify(call.args),
					...(call.isError === undefined ? {} : { isError: call.isError }),
					...(call.details === undefined ? {} : { details: JSON.stringify(call.details) }),
					...(call.image === undefined ? {} : { image: call.image }),
					...(call.diagnostics === undefined ? {} : { diagnostics: JSON.stringify(call.diagnostics) }),
					...(call.durationMs === undefined ? {} : { durationMs: call.durationMs }),
				},
				ctx,
			);
		await writer.answer({ text: answer }, ctx);
	}, context);
}

/** The run's line (the last one). */
export const LINE = "[data-transcript-activity]";

/** Step `index` (0-based) of the steps view. */
export function step(index: number): string {
	return `[data-transcript-steps] [data-step]:nth-child(${index + 1})`;
}

/** Presses the run's line and waits until the steps view shows its `count` steps. */
export async function showSteps(page: OpenedPage, count: number): Promise<void> {
	await page.browser.wait(`document.querySelector(${JSON.stringify(LINE)}) !== null`);
	await page.browser.click(LINE);
	await page.browser.wait(`document.querySelectorAll("[data-transcript-steps] [data-step]").length === ${count}`);
}

/**
 * Opens step `index` of the steps view and waits until its panel has opened for good: while it grows, the steps below
 * it move, and a click aimed at one of them lands elsewhere.
 */
export async function openStep(page: OpenedPage, index: number): Promise<void> {
	await page.browser.click(`${step(index)} button`);
	await page.browser.wait(`document.querySelector(${JSON.stringify(`${step(index)}[data-open]`)}) !== null`);
	await page.browser.wait(
		`document.querySelector("[data-transcript-steps]").getAnimations({ subtree: true }).length === 0`,
	);
}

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

/** A failing build's command (its output's 38 lines) and a listing whose 400 lines were spilled to a file. */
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

/** A `width` by `height` PNG of one colour, as base64: a picture a read returns. */
export function png(width: number, height: number): string {
	const row = Buffer.alloc(1 + width * 3);
	for (let x = 0; x < width; x++) row.set([0x6b, 0x4c, 0xd6], 1 + x * 3);
	const pixels = Buffer.concat(Array.from({ length: height }, () => row));
	const header = Buffer.alloc(13);
	header.writeUInt32BE(width, 0);
	header.writeUInt32BE(height, 4);
	header.set([8, 2, 0, 0, 0], 8);
	return Buffer.concat([
		Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
		chunk("IHDR", header),
		chunk("IDAT", deflateSync(pixels)),
		chunk("IEND", Buffer.alloc(0)),
	]).toString("base64");
}

/** A PNG chunk: its length, type, data and CRC. */
function chunk(type: string, data: Buffer): Buffer {
	const head = Buffer.alloc(8);
	head.writeUInt32BE(data.length, 0);
	head.write(type, 4, "ascii");
	const crc = Buffer.alloc(4);
	crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
	return Buffer.concat([head, data, crc]);
}

/** CRC-32 of `bytes`, as PNG computes it. */
function crc32(bytes: Buffer): number {
	let crc = 0xffffffff;
	for (const byte of bytes) {
		crc ^= byte;
		for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
	}
	return (crc ^ 0xffffffff) >>> 0;
}
