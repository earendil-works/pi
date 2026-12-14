// The owner's Plugins page on page stand-ins (`plugins-page.tsx`), the owner's `pi.control.plugins` served by the test:
// a plugin's sheet is its row's own, so a discovery without that plugin closes the sheet and leaves its history entry
// (Back then goes where it should, and the plugin found again opens nothing by itself); a built-in plugin's row shows
// the title its page facet gives under its declared name (`pi.<folder>`).

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context, type PluginPath } from "@earendil-works/p4/v1";
import {
	ControlPlugins,
	FailingOrder,
	type ListedPlugin,
	ListedPluginOrder,
	ProblemOrder,
} from "@earendil-works/p4/v1/control";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns, type StandIn, standInRows } from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { PluginsPage } from "../plugins-page.tsx";

const pi = ids.workspace("pi");

/** Plugin `plugin`, a page plugin of the built-ins' root, running. */
const row = (plugin: string): ListedPlugin => ({
	plugin: plugin as PluginPath,
	root: "/p4/plugins",
	facets: ["web"],
	state: { kind: "loaded" },
});

describe("the owner's Plugins page", () => {
	let page: PageStandIns;
	const plugins = standInRows("plugins", ListedPluginOrder, []);
	const problems = standInRows("problems", ProblemOrder, []);
	const failing = standInRows("failing", FailingOrder, []);

	beforeEach(async () => {
		plugins.set([row("notes"), row("polls"), row("identity")]);
		const served: StandIn = {
			serve: (host) =>
				host.serve(
					ControlPlugins,
					(_params, _principal, _admitted, self) => ({
						status: constant({ kind: "none" }),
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
		page = await pageStandIns(
			{
				as: { person: ids.person("anna"), name: "Anna", owner: true },
				tree: { workspace: pi, kind: ids.kind("pi.things.pi"), name: "Root" },
				builtIns: ["things", "identity"],
				serve: [plugins, problems, failing, served],
			},
			context,
		);
	});

	afterEach(async () => {
		await page.close(context);
	});

	const sheetOf = (plugin: string) => document.querySelector(`[data-chrome-plugin-sheet="${plugin}"]`);

	// Page audit: losing the row hid the sheet's dialog but kept its history entry: Back then closed an invisible sheet,
	// and the plugin found again before Back showed its sheet anew.
	it("closes a plugin's sheet and leaves its history entry once the plugin is gone", async () => {
		page.render(<PluginsPage />);
		const polls = await waitFor(() => {
			const found = document.querySelector<HTMLElement>('[data-chrome-plugin="polls"]');
			assert.ok(found !== null);
			return found;
		});
		const at = page.history.index;
		await page.user.click(polls);
		await waitFor(() => assert.ok(sheetOf("polls") !== null));
		await waitFor(() => assert.equal(page.history.index, at + 1));
		plugins.set([row("notes")]);
		await waitFor(() => assert.ok(sheetOf("polls") === null));
		await waitFor(() => assert.equal(page.history.index, at));
		// Found again: nothing opens by itself.
		plugins.set([row("notes"), row("polls")]);
		await waitFor(() => assert.ok(document.querySelector('[data-chrome-plugin="polls"]') !== null));
		await new Promise((turn) => setTimeout(turn, 50));
		assert.ok(sheetOf("polls") === null);
		assert.equal(page.history.index, at);
		assert.deepEqual(page.errors, []);
	});

	it("titles a built-in plugin by its declared name's title", async () => {
		page.render(<PluginsPage />);
		await waitFor(() =>
			assert.equal(
				document.querySelector('[data-chrome-plugin="identity"]')?.textContent?.includes("Pi Identity"),
				true,
			),
		);
		assert.deepEqual(page.errors, []);
	});
});
