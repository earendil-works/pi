// What the tour opens shows over it (`opens-in-place.tsx`), on page stand-ins: a thing's Settings a part inside opens
// shows in a sheet over the tour, titled by its name, the page staying where it was (the sheet's own history entry,
// no move); its close lands back on the tour; an app's arrival still moves the page.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { componentOf, Settings, type SettingsTarget, useLinks } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";
import { OpensInPlace } from "../opens-in-place.tsx";

const pi = ids.workspace("pi");
const radius = ids.thing("radius");

/** A part of the tour opening Radius's Settings, and an app. */
function Opener() {
	const links = useLinks();
	return (
		<>
			<button
				data-open-settings=""
				onClick={() => links.open({ kind: "thing", workspace: pi, thing: radius }, { kind: "settings" })}
				type="button"
			/>
			<button
				data-open-app=""
				onClick={() =>
					links.open({ kind: "workspace", workspace: pi }, { kind: "app", app: ids.view("p4-test.app") })
				}
				type="button"
			/>
		</>
	);
}

/** The element `selector` finds, once there. */
function present(selector: string): Promise<HTMLElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLElement>(selector);
		assert.ok(found !== null, `${selector} there`);
		return found;
	});
}

/** The Settings face as the thing it shows. */
function SettingsStandIn({ target }: { readonly target: SettingsTarget }) {
	return <p data-settings={target.kind === "thing" ? target.thing : target.workspace} />;
}

describe("what the tour opens", () => {
	let page: PageStandIns | undefined;
	afterEach(async () => {
		const opened = page;
		page = undefined;
		if (opened === undefined) return;
		try {
			assert.deepEqual(opened.errors, []);
		} finally {
			await opened.close(context);
		}
	});

	async function opened(): Promise<PageStandIns> {
		page = await pageStandIns(
			{
				tree: {
					workspace: pi,
					kind: ids.kind("pi.things.pi"),
					name: "Root",
					things: [{ thing: radius, kind: ids.kind("pi.radius.account"), name: "Radius", ticks: ["read"] }],
				},
				builtIns: ["things"],
				components: [componentOf(Settings, SettingsStandIn, { replaces: true })],
				address: "/",
			},
			context,
		);
		page.render(
			<OpensInPlace>
				<Opener />
			</OpensInPlace>,
		);
		return page;
	}

	it("shows a thing's Settings in a sheet over the tour, the page staying, and closes back to it", async () => {
		const tour = await opened();
		const url = tour.history.url;
		await tour.user.click(await present("[data-open-settings]"));
		await waitFor(() => assert.ok(document.querySelector(`[data-settings="${radius}"]`), "Radius's Settings"));
		await tour.screen.findByText("Radius");
		assert.equal(tour.history.url, url, "the page stays where it was");
		assert.ok(document.querySelector("[data-open-settings]"), "the tour under it");
		await tour.user.click(await present("[data-sheet-close]"));
		await waitFor(() => assert.ok(document.querySelector("[data-settings]") === null, "the sheet closed"));
		assert.equal(tour.history.url, url);
	});

	it("moves the page for an app's arrival", async () => {
		const tour = await opened();
		const moves = tour.log.moves.length;
		await tour.user.click(await present("[data-open-app]"));
		await waitFor(() => assert.equal(tour.log.moves.length, moves + 1, "one move"));
		assert.ok(document.querySelector("[data-settings]") === null, "no sheet");
	});
});
