// A step's code section (`step-code.tsx`) on page stand-ins: code in a language colored, its text as it is; code
// without one and a failure's error plain.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { CodeSection } from "../step-code.tsx";

const SCRIPT = "// Reads the notes\nconst notes = await tools.read({ path: 'a.md' });";

describe("a step's code section", () => {
	it("colors code in its language, leaves code without one and an error plain", async () => {
		const page = await pageStandIns({}, context);
		// jsdom has no animations; the code snippets' scroller asks for them.
		Element.prototype.getAnimations = () => [];
		try {
			page.render(
				<>
					<div data-case="script">
						<CodeSection label="Input" code={{ code: SCRIPT, language: "javascript" }} />
					</div>
					<div data-case="output">
						<CodeSection label="Output" code={{ code: SCRIPT }} />
					</div>
					<div data-case="error">
						<CodeSection label="Error" code={{ code: SCRIPT }} error />
					</div>
				</>,
			);
			const code = (name: string) => {
				const found = document.querySelector(`[data-case="${name}"] code`);
				assert.ok(found !== null, name);
				return found;
			};
			const script = await waitFor(() => code("script"));
			await waitFor(
				() => {
					const comments = [...script.querySelectorAll<HTMLElement>("span[style]")].filter((span) =>
						span.style.color.includes("--semantic-color-text-code-comment"),
					);
					assert.equal(comments[0]?.textContent, "// Reads the notes");
				},
				{ timeout: 30_000 },
			);
			assert.equal(script.textContent, SCRIPT);
			for (const name of ["output", "error"]) {
				assert.equal(code(name).querySelector("span[style]") === null, true, name);
				assert.equal(code(name).textContent, SCRIPT);
			}
		} finally {
			await page.close(context);
		}
	});
});
