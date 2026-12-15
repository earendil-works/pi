// The widget view (`widget-view.tsx`, `widget-frame.tsx`) on widget stand-ins: a version whose frame address is refused shows
// the refusal's words in the frame's place, at once and after a version that loaded (never the loading placeholder for
// good, nor the version before under this version's label); a return to a version shown before waits for its own new
// one-time address, never the one already used. The frame in a browser: `widget-view.test.ts`. Run with
// `node --conditions=source --import @earendil-works/p4/v1/testing/page --test
// plugins/html-widgets/test/widget-view.stand-ins.test.tsx`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { WidgetKind } from "../contract.ts";
import { WidgetScreen } from "../widget-view.tsx";

let page: PageStandIns | undefined;
afterEach(() => page?.close(context));

/** The widget's newest version: 2, no errors reported. */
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

/** The view at `version`, over a held widget whose Read is `read` (the view's props as a host gives them, cast once). */
function View({ version, read }: { readonly version: "newest" | number; readonly read: ReturnType<typeof readOf> }) {
	const props = {
		// Where the widget is seen from: its frame's hold names them.
		workspace: ids.workspace("w1"),
		thing: ids.thing("pg1", WidgetKind),
		held: { data: DATA, can: { read } },
		route: { value: version, go: () => {}, replace: () => {} },
	} as unknown as Parameters<typeof WidgetScreen>[0];
	return <WidgetScreen {...props} />;
}

/** What the frame's place shows: the version in the bar, the frame's version, a loading placeholder, an error line. */
function frameState() {
	return {
		label: document.querySelector("[data-html-widgets-version]")?.getAttribute("data-html-widgets-version"),
		frame: document.querySelector("[data-html-widgets-frame]")?.getAttribute("data-html-widgets-frame") ?? null,
		src: document.querySelector("[data-html-widgets-frame]")?.getAttribute("src") ?? null,
		loading: document.querySelector("[data-html-widgets-loading]") !== null,
		error: document.querySelector("[data-error-line]")?.textContent ?? null,
	};
}

describe("the widget view's frame", () => {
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

	// Astra, final round's recheck: back to version 1 while version 2's address was out drew version 1's first address
	// again, a one-time address already used.
	it("waits for a new address on a return to a version shown before, never the one already used", async () => {
		page = await pageStandIns({ builtIns: ["things"] }, context);
		const two = Promise.withResolvers<{ version: number; url: string }>();
		const again = Promise.withResolvers<{ version: number; url: string }>();
		// Version 1's first address until it was framed (asked twice at the mount: StrictMode's replay), then a new one.
		let framed = false;
		let askedAgain = 0;
		const read = {
			frame: ({ version }: { readonly version: number }) => {
				if (version === 2) return two.promise;
				if (!framed) return Promise.resolve({ version, url: "about:blank#first" });
				askedAgain++;
				return again.promise;
			},
			report: async () => null,
		};
		page.render(<View read={read} version={1} />);
		await waitFor(() => assert.equal(frameState().src, "about:blank#first", "version 1 framed"));
		framed = true;
		page.render(<View read={read} version="newest" />);
		await waitFor(() => assert.equal(frameState().loading, true, "version 2's placeholder"));
		page.render(<View read={read} version={1} />);
		await waitFor(() => assert.equal(askedAgain, 1, "version 1's address asked again"));
		assert.equal(frameState().src, null, "not version 1's address already used");
		assert.equal(frameState().loading, true, "version 1's placeholder while its new address is out");
		two.resolve({ version: 2, url: "about:blank#late" });
		again.resolve({ version: 1, url: "about:blank#again" });
		await waitFor(() => assert.equal(frameState().src, "about:blank#again", "version 1's new address"));
		assert.deepEqual(page.errors, []);
	});
});
