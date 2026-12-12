// The coding tools' cards' page tests' helpers: calls of read, write, edit and bash written into Deploy fix's main
// conversation as Durable writes them (their own output, their diagnostics rendered after it, an image, the edit's
// diff, the time taken), the run's line pressed to show them in the steps view, a step opened; and the calls each case
// writes.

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

/** Opens step `index` of the steps view and waits until its panel shows. */
export async function openStep(page: OpenedPage, index: number): Promise<void> {
	await page.browser.click(`${step(index)} button`);
	await page.browser.wait(`document.querySelector(${JSON.stringify(`${step(index)}[data-open]`)}) !== null`);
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
