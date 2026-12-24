// Where something comes from (`from-label.tsx`) in a page (`things-page.tsx`: the things probe): "set
// here" for none, "from <name>" for a workspace above on the reader's own path (its hold's name, Pi's as Global), and
// "inherited" for an id the reader may not hold (no name reaches the page). In a browser (`from-label.test.ts`): the
// label on every page (ERNDL-1768).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { waitFor } from "@testing-library/dom";
import { thingsPage } from "./things-page.tsx";

describe("FromLabel", () => {
	for (const [from, marker, text] of [
		[undefined, "here", "set here"],
		["team", "above", "from Team"],
		["pi", "above", "from Global"],
		["elsewhere", "above", "inherited"],
	] as const)
		it(`says ${text}${from === undefined ? "" : ` for ${from}`}`, async () => {
			// Pi > Team, where the reader is, and Elsewhere, a private place she is nowhere in.
			await thingsPage({}, async ({ pi, team, things, place }) => {
				const elsewhere = await place("Elsewhere", pi);
				await things.setPrivate({ workspace: elsewhere, private: true });
				const params: Record<string, string> = from === undefined ? {} : { from: { pi, team, elsewhere }[from] };
				return { probe: "from", params };
			});
			await waitFor(() => assert.equal(document.querySelector(`[data-things-from="${marker}"]`)?.textContent, text));
		});
});
