// The coding tools' cards in the steps view of the coding app's session area on page stand-ins
// (`test/coding-stand-ins.tsx`, the tools plugin's real page facet), at a phone's width and a desktop's, on calls written
// into the session's conversation as Durable writes them (`test/conversation-stand-in.ts`, the calls of `cards-page.ts`):
// a failed call's step says what went wrong in the card's words, how it failed at the end of its title's line ("exit
// 127", else "Failed"), and opens to its error without Durable's diagnostics block, nowhere on the page, its part
// followed by nothing, each error marked as one; a read cut short says so in a quiet line; a command's step is one
// terminal block: the command once, its output's last ten lines until "Show all N lines" (and back), a timeout's reason
// apart from its output, a spilled output's file in a quiet line, its word and time; its output as written (empty lines
// and trailing spaces counted and kept); an edit's step shows its Changes as a diff (added and removed lines marked), a
// write's its Content, neither the tool's sentence; a long diff's closed preview draws only the lines it shows. In a
// browser (`coding-cards.test.ts`): the failure's word whole on the title's line, nothing scrolling sideways but code,
// a diff's fills as wide as its widest line and the code's colors, a picture's read and its viewer, its Download
// (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, sessionOf } from "@earendil-works/pi-roam/v1";
import { DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import type { PageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { codingStandIns, DEPLOY_FIX, P3, PI, sessionModels } from "../../../test/coding-stand-ins.tsx";
import { type ConversationStandIn, conversationStandIn } from "../../../test/conversation-stand-in.ts";
import { pathTo } from "../../../test/page-tools.ts";
import { LINE, step, type Written } from "../../../test/steps-page.ts";
import { BUILD_OUTPUT, CHANGES, COMMANDS, EDIT_DIFF, FAILING } from "./cards-page.ts";

let page: PageStandIns | undefined;
let conversations: ConversationStandIn | undefined;

afterEach(async () => {
	const previous = conversations;
	conversations = undefined;
	try {
		if (page !== undefined) assert.deepEqual(page.errors, []);
	} finally {
		try {
			await page?.close(context);
		} finally {
			page = undefined;
			await previous?.close(context);
		}
	}
});

/** The element `selector` finds, once there. */
function present(selector: string): Promise<HTMLElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLElement>(selector);
		assert.ok(found !== null, `${selector} there`);
		return found;
	});
}

/** Deploy fix's page in the coding app at `viewport`, `calls` and the turn's `answer` written into it. */
async function written(viewport: typeof PHONE, calls: readonly Written[], answer: string): Promise<PageStandIns> {
	conversations = await conversationStandIn(sessionOf(DEPLOY_FIX), context);
	page = await codingStandIns(
		{
			address: pathTo([PI, P3, DEPLOY_FIX], "?app=pi.coding.app"),
			viewport,
			conversations: [conversations],
			serve: [sessionModels()],
			builtIns: ["tools"],
		},
		context,
	);
	const { writes } = conversations;
	for (const call of calls)
		await writes.call(
			{
				tool: call.tool,
				what: "",
				result: call.result,
				args: JSON.stringify(call.args),
				...(call.isError === undefined ? {} : { isError: call.isError }),
				...(call.details === undefined ? {} : { details: JSON.stringify(call.details) }),
				...(call.diagnostics === undefined ? {} : { diagnostics: JSON.stringify(call.diagnostics) }),
				...(call.durationMs === undefined ? {} : { durationMs: call.durationMs }),
			},
			context,
		);
	await writes.answer({ text: answer }, context);
	return page;
}

/** Presses the run's line and waits until the steps view shows its `count` steps, then opens each. */
async function openSteps(count: number): Promise<void> {
	await page!.user.click(await present(LINE));
	await waitFor(() =>
		assert.equal(document.querySelectorAll("[data-transcript-steps] [data-step]").length, count, `${count} steps`),
	);
	for (let index = 0; index < count; index++) {
		await page!.user.click(await present(`${step(index)} button`));
		await present(`${step(index)}[data-open]`);
	}
}

/**
 * The text a section's block draws: a diff's lines one a line (each its own element, which a browser's `innerText` sets
 * apart), else its text as written.
 */
function blockText(section: Element): string {
	const diff = [...section.querySelectorAll("[data-diff]")];
	if (diff.length > 0) return diff.map((line) => line.textContent).join("\n");
	return (
		section.querySelector("[data-tools-code-lines], [data-step-code], [data-transcript-images]")?.textContent ?? ""
	);
}

/** What step `index` shows: its button's words, its blocks' labels and lines, its quiet and failure lines. */
function shown(index: number) {
	const item = document.querySelector(step(index))!;
	const text = (selector: string) => item.querySelector(selector)?.textContent ?? null;
	return {
		button: item.querySelector("button")?.textContent ?? "",
		end: [...item.querySelectorAll("[data-step-failure], [data-step-time]")].map((part) => part.textContent).join(""),
		labels: [...item.querySelectorAll("section")].map((section) => section.firstElementChild?.textContent ?? ""),
		lines: [...item.querySelectorAll("section")].map(blockText),
		prompt: text("[data-tools-code-prompt]"),
		toggle: text("[data-tools-code] > button[aria-expanded]"),
		notes: [...item.querySelectorAll("[data-step-note]")].map((note) => note.textContent),
		error: text("[data-tools-command-error]"),
		spilled: text("[data-tools-command-spilled]"),
	};
}

/** Opens step `index`'s whole output (its block's Show all), or shows its last lines again. */
async function toggle(index: number): Promise<void> {
	await page!.user.click(await present(`${step(index)} [data-tools-code] > button[aria-expanded]`));
}

/** The lines step `index`'s block draws. */
const codeLines = (index: number) =>
	document.querySelector(`${step(index)} [data-tools-code-lines]`)?.textContent ?? "";

for (const viewport of [PHONE, DESKTOP]) {
	const form = viewport.phone ? "phone" : "desktop";

	describe(`the coding tools' cards on stand-ins (${form})`, () => {
		// The browser keeps the phone's run for the exit code whole at the end of the title's line.
		it(`a failed step says what went wrong in its words and opens to its error, never Durable's diagnostics block (${form})`, async () => {
			await written(viewport, FAILING, "Three things failed.");
			await openSteps(FAILING.length);
			const all = document.body.textContent ?? "";
			assert.ok(!all.includes("<harness>") && !all.includes("[error]"), "no diagnostics block anywhere");
			const [read, edit, bash] = [0, 1, 2].map(shown);
			assert.match(read!.button, /^Read secrets\.jsonserver\/secrets\.json doesn't exist\./, "the read's words");
			// A failure without a card's word says Failed, as a step row does.
			assert.equal(read!.end, ", Failed,  · 12ms", "Failed, and its time");
			assert.deepEqual(read!.labels, ["Error"], "the read's error alone");
			assert.equal(
				read!.lines[0],
				"ENOENT: no such file or directory, open '/home/kim/webshop/server/secrets.json'",
				"the read's error",
			);
			assert.match(
				edit!.button,
				/^Edited package\.jsonCould not find the exact text in package\.json/,
				"the edit's",
			);
			assert.deepEqual(edit!.labels, ["Changes", "Error"], "what it asked for, then why it failed");
			assert.equal(edit!.lines[0], '@@\n-"version": "9.9.9"\n+"version": "2.3.2"', "its changes");
			assert.match(edit!.lines[1] ?? "", /^Could not find the exact text in package\.json/, "its error");
			assert.match(bash!.button, /^Ran \.\/deploy\.sh --dry-run\/bin\/bash: line 1/, "the command's words");
			assert.equal(bash!.end, ", exit 127,  · 240ms", "its exit code and time");
			assert.deepEqual(bash!.labels, ["Terminal"], "one terminal block");
			assert.equal(bash!.prompt, "$ ./deploy.sh --dry-run", "the command once");
			assert.equal(bash!.lines[0], "/bin/bash: line 1: ./deploy.sh: No such file or directory", "its output");
			// Opus, merge recheck: a step's own part was followed by "No output.".
			const panels = [0, 1, 2].map(
				(index) => document.querySelector(`${step(index)} [role="region"]`)?.textContent?.trimEnd() ?? "",
			);
			assert.ok(
				panels.every((panel) => !panel.includes("No output.")),
				`nothing after a part: ${panels.join(" | ")}`,
			);
			const error = (edit!.lines[1] ?? "").trimEnd();
			assert.ok(error !== "" && panels[1]!.endsWith(error), "a failed edit's panel ends with its error");
			assert.equal(
				document.querySelectorAll("[data-transcript-steps] section:is([data-step-error], [data-tools-code-error])")
					.length,
				3,
				"each error marked as one",
			);
		});

		// Opus question 1, answered: a reader must tell a read was partial.
		it(`a read cut short says so in a quiet line under its output; other notes say nothing (${form})`, async () => {
			const showing = "Showing lines 1-2000 of 5000. Use offset=2001 to continue.";
			await written(
				viewport,
				[
					{
						tool: "read",
						args: { path: "big.log" },
						result: "line 1\nline 2",
						diagnostics: [
							{ severity: "info", code: "truncated", message: showing },
							{ severity: "warn", code: "truncated", message: "Output truncated: 3 lines dropped" },
							{ severity: "info", message: "said nothing new" },
						],
					},
				],
				"Read it.",
			);
			await openSteps(1);
			// Without Durable's hint to the model: the reader reads on with Show all, not with an offset.
			assert.deepEqual(
				shown(0).notes,
				["Showing lines 1-2000 of 5000.", "Output truncated: 3 lines dropped"],
				"the cut's notes, without the hint",
			);
		});

		// The browser keeps the phone's run for nothing scrolling sideways but code.
		it(`a command's step: one terminal block, the command once, its output's last lines until Show all, its word and time (${form})`, async () => {
			await written(viewport, COMMANDS, "The build fails.");
			await openSteps(COMMANDS.length);
			const [build, listing, upload] = [0, 1, 2].map(shown);
			assert.equal(build!.end, ", exit 1,  · 2.3s", "its exit code and time");
			assert.deepEqual(build!.labels, ["Terminal"], "no Input section");
			assert.equal(build!.prompt, "$ npm run build 2>&1 | tail -40", "the command once");
			assert.equal(build!.lines[0], BUILD_OUTPUT.split("\n").slice(-10).join("\n"), "its last ten lines");
			assert.equal(build!.toggle, "Show all 38 lines", "Show all its lines");
			assert.equal(listing!.end, ", 61ms", "a command that went well: its time");
			assert.equal(listing!.toggle, "Show all 400 lines", "the listing's Show all");
			assert.equal(listing!.spilled, "The whole output is in /tmp/pi-bash-1a2b3c.log", "where the whole output is");
			assert.equal(
				document.querySelector<HTMLElement>(`${step(0)} section`)?.dataset.toolsCodeError,
				"",
				"the failed command's block marked",
			);
			// Opus M1, Astra must 4: a timeout says why, apart from the output it printed before.
			assert.match(upload!.button, /^Ran \.\/upload\.shCommand timed out after 30 seconds/, "the timeout's words");
			assert.equal(upload!.end, ", timed out,  · 30s", "timed out");
			assert.equal(upload!.lines[0], "uploading dist/app.js\nuploading dist/app.css", "its output");
			assert.equal(upload!.error, "Command timed out after 30 seconds", "its reason, apart");
			assert.equal(upload!.toggle, null, "two lines: nothing to open");
			await toggle(0);
			await waitFor(() => assert.equal(codeLines(0).split("\n").length, 38, "every line"));
			assert.equal(shown(0).toggle, "Show the last 10 lines", "and back");
		});

		// Opus: an edit's fills and the code's colors stay in the browser's phone run.
		it(`an edit's step shows its Changes as a diff, a write's its Content: never the tool's sentence (${form})`, async () => {
			await written(viewport, CHANGES, "Fixed the import.");
			await openSteps(CHANGES.length);
			const [edit, write] = [0, 1].map(shown);
			assert.deepEqual(edit!.labels, ["Changes"], "its changes alone: no input, no sentence");
			assert.deepEqual(
				[...document.querySelectorAll<HTMLElement>(`${step(0)} [data-diff]`)].map((line) => line.dataset.diff),
				["same", "same", "same", "remove", "add", "same", "same"],
				"its lines marked",
			);
			assert.equal(edit!.lines[0], EDIT_DIFF, "the diff");
			assert.deepEqual(write!.labels, ["Content"], "a write's content");
			assert.match(write!.lines[0] ?? "", /^\/\/ The webshop's design tokens\./, "the content written");
			assert.ok(
				!(document.querySelector("[data-transcript-steps]")?.textContent ?? "").includes("Successfully"),
				"never the tool's sentence",
			);
		});

		// Astra should: a closed 12-line preview of a 2,000-line diff mounted every line.
		it(`a long diff's closed preview draws only the lines it shows, the rest on Show all (${form})`, async () => {
			const removed = Array.from({ length: 1000 }, (_, index) => `-${String(index + 1).padStart(4)} old ${index}`);
			const added = Array.from({ length: 1000 }, (_, index) => `+${String(index + 1).padStart(4)} new ${index}`);
			const diff = [...removed, ...added].join("\n");
			await written(
				viewport,
				[{ tool: "edit", args: { path: "snapshot.txt", edits: [] }, result: "ok", details: { diff } }],
				"Replaced.",
			);
			await openSteps(1);
			const count = () => document.querySelectorAll(`${step(0)} [data-diff]`).length;
			assert.equal(count(), 12, "its first twelve lines");
			assert.equal(shown(0).toggle, "Show all 2000 lines", "Show all its lines");
			await toggle(0);
			await waitFor(() => assert.equal(count(), 2000, "every line"));
		});
	});
}

// The phone's run, the output as the page draws it, stays in the browser.
describe("a command's output on stand-ins", () => {
	// Astra should: trimming the output lost its empty lines and trailing spaces, and miscounted its lines.
	it("shows as written: its empty lines and trailing spaces counted and kept (desktop)", async () => {
		const output = `${Array.from({ length: 10 }, (_, index) => `line ${index + 1}`).join("\n")}  \n\n\n`;
		await written(DESKTOP, [{ tool: "bash", args: { command: "cat fixture" }, result: output }], "Printed.");
		await openSteps(1);
		assert.equal(shown(0).toggle, "Show all 12 lines", "twelve lines counted");
		await toggle(0);
		await waitFor(() => assert.equal(codeLines(0), output.slice(0, -1), "as written"));
	});
});
