// A place shown in another app in a page of its own (`chrome-world.tsx`, the commands plugin loaded; the browser's
// `switcher-view.test.ts`, ERNDL-1768): an app picked with Switch app shows the place in it, one step; moves stay in
// that app (the test app's opening probe, naming no destination) until a place opening with another app; Back and
// Forward step through those entries, back to the place in its own app. The platform is Windows here, so `mod` is
// Ctrl.
// roam-test: plugins test/plugins/test-app test/plugins/test-home test/plugins/chrome-kinds

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { menuClosed, openMenu, pickRow } from "../../../test/command-menu.ts";
import { onPlatform } from "../../../test/platform.ts";
import { at, chromePage, press } from "./chrome-world.tsx";

const NESTED = "roam-test-app.nested";
const GLOBAL = "roam-test-app.global";
const APP = "roam-test-app.app";

/** The address of `ids` in the app `app`. */
const pathTo = (ids: readonly string[], app: string) => `/w/${ids.join("/")}?app=${app}`;

/** Waits for `app` drawing the page with its path ending at `id`. */
const drawn = (app: string, id: string) =>
	waitFor(() => {
		const shown = document.querySelector<HTMLElement>(`[data-app="${app}"]`)?.dataset;
		assert.ok(shown?.path?.endsWith(id) === true, `${app} drawing ${id}`);
	});

/** Opens workspace `id` through the app's opening probe (`useLinks().open`, naming no destination). */
async function openById(page: ComponentPage, id: string): Promise<void> {
	await waitFor(() => assert.ok(document.querySelector("[data-open-id]") !== null, "the opening probe"));
	document.querySelector<HTMLInputElement>("[data-open-id]")!.value = id;
	await press(page, "[data-open-target]");
}

describe("a place shown in another app", () => {
	onPlatform("Win32");

	for (const viewport of [DESKTOP, PHONE])
		it(`shows the place in that app; moves stay in it until a place opening with another app; Back steps back (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const {
				page,
				tree: { PI, A, C, O, N },
			} = await chromePage({ address: ({ PI, A, C }) => `/w/${PI}/${A}/${C}`, viewport, commands: true });
			await at(pathTo([PI, A, C], APP));
			const start = navigation.currentEntry!.index;
			await openMenu(page, "Switch app…");
			await pickRow(page, "Switch app…");
			await pickRow(page, "Global");
			await waitFor(menuClosed);
			await at(pathTo([PI, A, C], GLOBAL));
			await drawn(GLOBAL, C);
			assert.equal(navigation.currentEntry!.index, start + 1);
			// O has no Opens with of its own (A's above it doesn't count): the move stays in the app picked.
			await openById(page, O);
			await at(pathTo([PI, A, O], GLOBAL));
			await drawn(GLOBAL, O);
			assert.equal(navigation.currentEntry!.index, start + 2);
			// N opens with the nested app: the move goes there.
			await openById(page, N);
			await at(pathTo([PI, A, N], NESTED));
			await drawn(NESTED, N);
			assert.equal(navigation.currentEntry!.index, start + 3);
			history.back();
			await at(pathTo([PI, A, O], GLOBAL));
			await drawn(GLOBAL, O);
			history.back();
			await at(pathTo([PI, A, C], GLOBAL));
			history.forward();
			await at(pathTo([PI, A, O], GLOBAL));
			await drawn(GLOBAL, O);
			history.back();
			await at(pathTo([PI, A, C], GLOBAL));
			await drawn(GLOBAL, C);
			history.back();
			await at(pathTo([PI, A, C], APP));
			assert.equal(navigation.currentEntry!.index, start);
		});
});
