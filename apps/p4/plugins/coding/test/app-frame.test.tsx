// The coding app's frame (`app-frame.tsx`) on page stand-ins (`coding-stand-ins.tsx`): collapsing and opening the
// sidebar moves no history (neither is a step); the owner's Plugins chip leads the title bar, at the rail's head, while
// a plugin changed, never among the session's items. The frame in a browser on the real server: `app-frame.test.ts`
// (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import {
	ControlPlugins,
	FailingOrder,
	ListedPluginOrder,
	type PluginsStatus,
	ProblemOrder,
} from "@earendil-works/p4/v1/control";
import { DESKTOP } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, type StandIn, standInRows, standInValue } from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { at, codingStandIns, DEPLOY_FIX, P3, PI } from "./coding-stand-ins.tsx";

let page: PageStandIns | undefined;

afterEach(async () => {
	await page?.close(context);
	page = undefined;
});

/** The element `selector` finds, once there. */
function present(selector: string): Promise<HTMLElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLElement>(selector);
		assert.ok(found !== null, `${selector} there`);
		return found;
	});
}

const BAR = "[data-title-bar]";
const HEADER = "[data-coding-session-header]";
const COLLAPSE = `${BAR} [data-coding-rail-collapse]`;
const RAIL = "[data-coding-sidebar] [data-coding-rail]";

describe("the coding app's sidebar", () => {
	it("moves no history as it collapses and opens: neither is a step (desktop)", async () => {
		page = await codingStandIns({ address: at([PI, P3, DEPLOY_FIX]), viewport: DESKTOP }, context);
		await present(RAIL);
		const before = [page.history.url, page.log.moves.length];
		await page.user.click(await present(COLLAPSE));
		await waitFor(() => assert.equal(document.querySelector(COLLAPSE)?.getAttribute("aria-expanded"), "false"));
		await page.user.click(await present(COLLAPSE));
		await waitFor(() => assert.equal(document.querySelector(COLLAPSE)?.getAttribute("aria-expanded"), "true"));
		await present(RAIL);
		assert.deepEqual([page.history.url, page.log.moves.length], before, "no move");
		assert.deepEqual(page.errors, []);
	});
});

describe("the app's items in the title bar", () => {
	it("shows the owner's Plugins chip leading the title bar while a plugin changed (desktop)", async () => {
		const status = standInValue<PluginsStatus>({ kind: "none" });
		const plugins = standInRows("plugins", ListedPluginOrder, []);
		const problems = standInRows("problems", ProblemOrder, []);
		const failing = standInRows("failing", FailingOrder, []);
		// The owner's `pi.control.plugins`: its status the case's, its lists empty.
		const control: StandIn = {
			serve: (host) =>
				host.serve(
					ControlPlugins,
					(_params, _principal, _admitted, self) => ({
						status: status.watch(self),
						plugins: plugins.list(self, "plugins").value,
						problems: problems.list(self, "problems").value,
						failing: failing.list(self, "failing").value,
						marks: constant({ dirty: [], install: [], set: true, base: [] }),
						lastApply: constant(null),
						supervised: constant(false),
						apply: async () => ({ seq: 1 }),
						restart: async () => ({}),
					}),
					{ admit: () => constant(allow({})) },
				),
		};
		page = await codingStandIns(
			{
				address: at([PI, P3, DEPLOY_FIX]),
				viewport: DESKTOP,
				serve: [plugins, problems, failing, control],
			},
			context,
		);
		await present(`${BAR} [data-coding-rail-head] [data-switcher]`);
		await waitFor(() =>
			assert.ok(
				page!.frames.holds().some(({ contract }) => contract === ControlPlugins.name),
				"the owner holds the plugins",
			),
		);
		assert.ok(document.querySelector("[data-plugins-chip]") === null, "no chip while nothing changed");
		status.set({ kind: "changed", count: 1 });
		await present(`${BAR} [data-coding-rail-head] [data-plugins-chip]`);
		assert.ok(document.querySelector(`${HEADER} [data-plugins-chip]`) === null, "not among the session's items");
		assert.deepEqual(page.errors, []);
	});
});
