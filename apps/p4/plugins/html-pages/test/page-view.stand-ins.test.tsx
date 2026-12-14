// The page view (`page-view.tsx`, `page-frame.tsx`) on page stand-ins: a version whose frame address is refused shows
// the refusal's words in the frame's place, at once and after a version that loaded (never the loading placeholder for
// good, nor the version before under this version's label). The frame in a browser: `page-view.test.ts`. Run with
// `node --conditions=source --import @earendil-works/p4/v1/testing/page --test
// plugins/html-pages/test/page-view.stand-ins.test.tsx`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { PageScreen } from "../page-view.tsx";

let page: PageStandIns | undefined;
afterEach(() => page?.close(context));

/** The page's newest version: 2, no errors reported. */
const DATA = { newest: { version: 2 }, errors: { version: 2, errors: [] } };

/** Read whose version 1 has a frame address and version 2 is refused once `refusal` lets it answer. */
function readOf(refusal: Promise<void>) {
	return {
		frame: async ({ version }: { readonly version: number }) => {
			if (version === 1) return { version, url: "about:blank#v1" };
			await refusal;
			throw new Error("version 2 refused");
		},
		report: async () => null,
	};
}

/** The view at `version`, over a held page whose Read is `read` (the view's props as a host gives them, cast once). */
function View({ version, read }: { readonly version: "newest" | number; readonly read: ReturnType<typeof readOf> }) {
	const props = {
		held: { data: DATA, can: { read } },
		route: { value: version, go: () => {}, replace: () => {} },
	} as unknown as Parameters<typeof PageScreen>[0];
	return <PageScreen {...props} />;
}

/** What the frame's place shows: the version in the bar, the frame's version, a loading placeholder, an error line. */
function frameState() {
	return {
		label: document.querySelector("[data-html-pages-version]")?.getAttribute("data-html-pages-version"),
		frame: document.querySelector("[data-html-pages-frame]")?.getAttribute("data-html-pages-frame") ?? null,
		loading: document.querySelector("[data-html-pages-loading]") !== null,
		error: document.querySelector("[data-error-line]")?.textContent ?? null,
	};
}

describe("the page view's frame", () => {
	// Astra, final round: a refused address left the placeholder for good, or the version before under this label.
	it("shows a refused first address's words in the frame's place", async () => {
		page = await pageStandIns({ builtIns: ["things"] }, context);
		page.render(<View read={readOf(Promise.resolve())} version="newest" />);
		await waitFor(() => assert.match(frameState().error ?? "", /version 2 refused/, "the refusal's words"));
		const state = frameState();
		assert.equal(state.label, "2");
		assert.equal(state.frame, null, "no frame");
		assert.equal(state.loading, false, "not loading for good");
		assert.deepEqual(page.errors, []);
	});

	it("shows a refused address's words after a version that loaded, not that version's frame", async () => {
		page = await pageStandIns({ builtIns: ["things"] }, context);
		const refusal = Promise.withResolvers<void>();
		const read = readOf(refusal.promise);
		page.render(<View read={read} version={1} />);
		await waitFor(() => assert.equal(frameState().frame, "1", "version 1 framed"));
		page.render(<View read={read} version="newest" />);
		// While version 2's address is out: its placeholder, version 1's frame gone.
		await waitFor(() => assert.equal(frameState().frame, null, "no frame of version 1 under version 2's label"));
		assert.equal(frameState().loading, true, "version 2's placeholder while its address is out");
		refusal.resolve();
		await waitFor(() => assert.match(frameState().error ?? "", /version 2 refused/, "the refusal's words"));
		const state = frameState();
		assert.equal(state.label, "2");
		assert.equal(state.frame, null, "no frame of version 1 under version 2's label");
		assert.deepEqual(page.errors, []);
	});
});
