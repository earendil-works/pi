// A rail row's access mark (`rail-access.tsx`) on page stand-ins: nothing for a place neither Private, shared nor
// elevated; a bolt for a session whose agents hold elevations (target §11 "Elevations"), before the lock of a Private
// one, its tooltip's label counting both.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { DESKTOP } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { RailAccess } from "../rail-access.tsx";

let page: PageStandIns | undefined;

afterEach(async () => {
	const opened = page;
	page = undefined;
	await opened?.close(context);
});

describe("a rail row's access mark", () => {
	it("is nothing for a place neither Private, shared nor elevated", async () => {
		page = await pageStandIns({ viewport: DESKTOP }, context);
		page.render(
			<div data-test-row="">
				<RailAccess access={{ private: false, count: 0, elevated: 0 }} />
			</div>,
		);
		await waitFor(() => assert.ok(document.querySelector("[data-test-row]") !== null, "drawn"));
		assert.ok(document.querySelector("[data-coding-access]") === null, "no mark");
		assert.deepEqual(page.errors, []);
	});

	it("shows a bolt before the lock for a Private session whose agents hold elevations, counted in its label", async () => {
		page = await pageStandIns({ viewport: DESKTOP }, context);
		page.render(<RailAccess access={{ private: true, count: 0, elevated: 2 }} />);
		const mark = await waitFor(() => {
			const found = document.querySelector<HTMLElement>("[data-coding-access]");
			assert.ok(found !== null, "the mark there");
			return found;
		});
		assert.equal(mark.dataset.codingAccessElevated, "2", "two elevations");
		assert.equal(mark.getAttribute("aria-label"), "The agents are Admin at 2 places · Private", "its label");
		assert.equal(mark.querySelectorAll("svg").length, 2, "a bolt and a lock");
		assert.deepEqual(page.errors, []);
	});
});
