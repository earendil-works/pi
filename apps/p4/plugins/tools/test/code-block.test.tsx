// The coding tools' code blocks (`code-block.tsx`, `diff-lines.tsx`, `file-details.tsx`) colored on page stand-ins: a
// write's content in its file's language; an edit's changes marked by their signs, their code after the sign and line
// number colored in the file's language, each side of the file tokenized apart (a template opened on a removed line
// colors none of the new side's lines); Durable's gap and a replacement's head plain; a failure's error and a file
// whose name names no language plain; a command's terminal plain.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type JsonObject } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { pageStandIns } from "@earendil-works/p4/v1/testing/page";
import type { ToolCall } from "@earendil-works/p4/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import { CommandDetail } from "../command-detail.tsx";
import { EditDetail, WriteDetail } from "../file-details.tsx";

/** A call of `name` with `args`, done. */
function call(name: string, args: JsonObject, extra: Partial<ToolCall> = {}): ToolCall {
	return {
		name,
		args: { kind: "object", value: args },
		status: "done",
		session: ids.session("s"),
		toolCall: "c1",
		output: "",
		images: [],
		diagnostics: [],
		...extra,
	};
}

/** The spans under `root` in the code theme's `role`, by their text. */
function colored(root: Element, role: string): string[] {
	return [...root.querySelectorAll<HTMLElement>("span[style]")]
		.filter((span) => span.style.color.includes(`--semantic-color-text-code-${role}`))
		.map((span) => span.textContent ?? "");
}

/** The element `selector` finds, once rendered. */
function rendered(selector: string): Promise<Element> {
	return waitFor(() => {
		const found = document.querySelector(selector);
		assert.ok(found !== null, selector);
		return found;
	});
}

describe("the coding tools' code blocks", () => {
	it("color a write's content in its file's language, plain for a name that names none and a command's output", async () => {
		const page = await pageStandIns({}, context);
		// jsdom has no animations; the code snippets' scroller asks for them.
		Element.prototype.getAnimations = () => [];
		try {
			page.render(
				<>
					<div data-case="ts">
						<WriteDetail call={call("write", { path: "src/a.ts", content: "export const a = 1;" })} />
					</div>
					<div data-case="license">
						<WriteDetail call={call("write", { path: "LICENSE", content: "export const a = 1;" })} />
					</div>
					<div data-case="bash">
						<CommandDetail call={call("bash", { command: "cat a.ts" }, { output: "export const a = 1;" })} />
					</div>
				</>,
			);
			const ts = await rendered('[data-case="ts"] [data-tools-code-lines]');
			await waitFor(() => assert.deepEqual(colored(ts, "keyword"), ["export", "const"]), { timeout: 30_000 });
			assert.equal(ts.textContent, "export const a = 1;");
			for (const name of ["license", "bash"]) {
				const plain = await rendered(`[data-case="${name}"] [data-tools-code-lines]`);
				assert.equal(plain.querySelector("span[style]") === null, true, name);
				assert.equal(plain.textContent, "export const a = 1;");
			}
		} finally {
			await page.close(context);
		}
	});

	it("color an edit's diff after its signs and numbers, each side of the file apart", async () => {
		const page = await pageStandIns({}, context);
		Element.prototype.getAnimations = () => [];
		// Durable's display diff: a template opened on the old line, none on the new one; a gap; the context after.
		const diff = ["-1 const a = `", "+1 const a = 1;", " 2 const b = 2;", "   ...", " 9 const c = 3;"].join("\n");
		const done = call("edit", { path: "src/a.ts", edits: [] }, { details: { diff } });
		try {
			page.render(<EditDetail call={done} />);
			const lines = await rendered("[data-tools-code-lines]");
			// Colored once the last line is: both sides tokenized.
			await waitFor(() => assert.ok(lines.querySelector("[data-diff]:last-child span[style]") !== null), {
				timeout: 30_000,
			});
			const marked = [...lines.querySelectorAll<HTMLElement>("[data-diff]")].map((line) => [
				line.dataset.diff,
				line.textContent,
			]);
			assert.deepEqual(marked, [
				["remove", "-1 const a = `"],
				["add", "+1 const a = 1;"],
				["same", " 2 const b = 2;"],
				["same", "   ..."],
				["same", " 9 const c = 3;"],
			]);
			// Every line's `const` a keyword but the removed one's template: the new side never reads the old one's.
			const [removed, added, context2, gap, last] = lines.querySelectorAll("[data-diff]");
			assert.ok(colored(removed!, "string").includes("`"), "the removed line's template opens");
			assert.deepEqual(colored(added!, "keyword"), ["const"]);
			assert.deepEqual(colored(context2!, "keyword"), ["const"], "a context line reads as the new side has it");
			assert.deepEqual(colored(last!, "keyword"), ["const"], "a context line reads as the new side has it");
			assert.equal(gap!.querySelector("[style*='--semantic-color-text-code-']") === null, true, "a gap is plain");
			// The sign and number stay the line's own text, outside the colors.
			assert.equal(added!.firstChild?.textContent, "+1 ");
		} finally {
			await page.close(context);
		}
	});

	it("color the replacements an edit asked for, a replacement's head plain; a failure's error plain", async () => {
		const page = await pageStandIns({}, context);
		Element.prototype.getAnimations = () => [];
		const failed = call(
			"edit",
			{ path: "a.py", edits: [{ oldText: "def a():", newText: "def b():" }] },
			{ status: "error", diagnostics: [{ severity: "error", code: "tool_error", message: "def a(): not found" }] },
		);
		try {
			page.render(<EditDetail call={failed} />);
			const [changes, error] = await waitFor(() => {
				const blocks = document.querySelectorAll("[data-tools-code-lines]");
				assert.equal(blocks.length, 2);
				return [...blocks];
			});
			await waitFor(() => assert.deepEqual(colored(changes!, "keyword"), ["def", "def"]), { timeout: 30_000 });
			const head = changes!.querySelector('[data-diff="hunk"]');
			assert.equal(head?.textContent, "@@");
			assert.equal(head?.querySelector("[style*='--semantic-color-text-code-']") === null, true);
			assert.equal(error!.querySelector("span[style]") === null, true);
			assert.equal(error!.textContent, "def a(): not found");
		} finally {
			await page.close(context);
		}
	});
});
