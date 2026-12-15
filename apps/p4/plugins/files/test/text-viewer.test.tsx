// The text viewer (`text-viewer.tsx`) on page stand-ins: a file's text as it is, a line each, numbered, colored in the
// language its name says (`codeLanguage`), plain for a name that names none; the card told it shows; a line asked
// marked in the gutter and the text, the last for one past the end, the text and its numbers as they are.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import type { ViewedFile, ViewerStatus } from "../contract.web.ts";
import { TEXT_VIEWER } from "../text-viewer.tsx";

/** File `name` holding `text`, as the viewer reads it. */
function file(name: string, text: string): ViewedFile {
	return {
		name,
		path: `/work/${name}`,
		size: text.length,
		text: async () => text,
		url: async () => "",
		page: async () => "",
	};
}

const SOURCE = "def a():\n    return 'b'\n";

describe("the text viewer", () => {
	it("shows a file's text as it is, numbered by line, colored in the language its name says, plain for a name that names none", async () => {
		const page = await pageStandIns({}, context);
		const statuses: ViewerStatus[] = [];
		const onStatus = (status: ViewerStatus) => void statuses.push(status);
		const Viewer = TEXT_VIEWER.component;
		try {
			page.render(
				<>
					<div data-case="py">
						<Viewer file={file("a.py", SOURCE)} place="pane" onStatus={onStatus} />
					</div>
					<div data-case="license">
						<Viewer file={file("LICENSE", SOURCE)} place="pane" onStatus={onStatus} />
					</div>
				</>,
			);
			const py = await waitFor(() => {
				const shown = document.querySelector('[data-case="py"] [data-files-text]');
				assert.ok(shown !== null);
				return shown;
			});
			await waitFor(() => {
				const keywords = [...py.querySelectorAll<HTMLElement>("span[style]")].filter((span) =>
					span.style.color.includes("--semantic-color-text-code-keyword"),
				);
				assert.deepEqual(
					keywords.map((span) => span.textContent),
					["def", "return"],
					"the file's keywords in the keyword color",
				);
			});
			assert.equal(py.textContent, SOURCE);
			assert.equal(
				document.querySelector('[data-case="py"] [data-files-gutter]')?.textContent,
				"1\n2\n3",
				"a number a line",
			);
			const license = document.querySelector('[data-case="license"] [data-files-text]');
			assert.equal(license?.querySelector("span[style]") === null, true);
			assert.equal(license?.textContent, SOURCE);
			assert.deepEqual(statuses, [{ kind: "shown" }, { kind: "shown" }]);
		} finally {
			await page.close(context);
		}
	});

	it("marks a line asked in the gutter and the text, the last for one past the end, the text as it is", async () => {
		const page = await pageStandIns({}, context);
		const Viewer = TEXT_VIEWER.component;
		try {
			page.render(
				<>
					<div data-case="second">
						<Viewer file={file("a.py", SOURCE)} line={2} place="pane" onStatus={() => {}} />
					</div>
					<div data-case="past">
						<Viewer file={file("b.py", SOURCE)} line={40} place="pane" onStatus={() => {}} />
					</div>
				</>,
			);
			const marks = (name: string) =>
				[...document.querySelectorAll(`[data-case="${name}"] [data-files-line-mark]`)].map((mark) =>
					mark.getAttribute("data-files-line-mark"),
				);
			await waitFor(() => assert.deepEqual(marks("second"), ["2", "2"], "line 2 in the gutter and the text"));
			assert.deepEqual(marks("past"), ["3", "3"], "the last line: the text's final break starts it");
			assert.equal(document.querySelector('[data-case="second"] [data-files-text]')?.textContent, SOURCE);
			assert.equal(document.querySelector('[data-case="second"] [data-files-gutter]')?.textContent, "1\n2\n3");
		} finally {
			await page.close(context);
		}
	});
});
