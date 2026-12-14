// The text viewer (`text-viewer.tsx`) on page stand-ins: a file's text as it is, a line each, numbered, colored in the
// language its name says (`codeLanguage`), plain for a name that names none; the card told it shows.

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

/** The lines `shown` draws, each its number and its text. */
function lines(shown: Element): string[] {
	return [...shown.querySelectorAll("[data-line]")].map(
		(line) => `${line.getAttribute("data-line")} ${line.textContent}`,
	);
}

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
			assert.deepEqual(lines(py), ["1 def a():", "2     return 'b'", "3 "], "a line each, numbered");
			const license = document.querySelector('[data-case="license"] [data-files-text]');
			assert.equal(license?.querySelector("span[style]") === null, true);
			assert.deepEqual(license === null ? [] : lines(license), ["1 def a():", "2     return 'b'", "3 "]);
			assert.deepEqual(statuses, [{ kind: "shown" }, { kind: "shown" }]);
		} finally {
			await page.close(context);
		}
	});
});
