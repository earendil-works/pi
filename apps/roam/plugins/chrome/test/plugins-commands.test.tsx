// The owner's plugin commands (`plugins-commands.tsx`) on page stand-ins, the owner's `pi.control.plugins` served by
// the test, run from the command menu (the commands plugin loaded): Plugins opens the Plugins page; Apply plugin
// changes is offered only while the chip says plugins changed, and runs the Plugins page's call; Restart server is
// offered only under a supervisor and while the device policy's file has no problem the next start would refuse, asks in
// the confirm once the menu closed, whose Restart restarts the server; a person who isn't an owner is offered none of
// them. The platform is Windows here, so `mod` is Ctrl.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context, type PluginsPolicy } from "@earendil-works/pi-roam/v1";
import {
	ControlPlugins,
	FailingOrder,
	PageErrorOrder,
	type PluginDetails,
	PluginEntryOrder,
	type PluginsStatus,
	ProblemOrder,
} from "@earendil-works/pi-roam/v1/control";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, type StandIn, standInRows } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { menuClosed, menuRows, openMenu, pickRow, piKeysStandIn } from "../../../test/command-menu-rows.ts";
import { QUIET_SOURCES } from "../../../test/owner-plugins-stand-in.ts";
import { PLUGINS_PAGE } from "../plugins-chip.tsx";

const pi = ids.workspace("pi");

/** A plugin's details where no case asks for them. */
const NO_DETAILS: PluginDetails = {
	warnings: [],
	requires: [],
	needs: [],
	neededBy: [],
	docs: { readme: false, changelog: false },
	folder: "",
};

/** No device policy over plugins: nothing waits for a restart. */
const NO_POLICY: PluginsPolicy = { ownFolder: { on: true, origin: null }, change: { kind: "same" } };

/**
 * The owner's plugins as the case sets them: the chip's status, whether a supervisor runs the server, and the device
 * policy over plugins.
 */
function served(status: PluginsStatus, supervised: boolean, policy: PluginsPolicy = NO_POLICY): StandIn {
	const plugins = standInRows("plugins", PluginEntryOrder, []);
	const problems = standInRows("problems", ProblemOrder, []);
	const failing = standInRows("failing", FailingOrder, []);
	const pageErrors = standInRows("page-errors", PageErrorOrder, []);
	return {
		serve: (host, calls) => {
			plugins.serve(host);
			problems.serve(host);
			failing.serve(host);
			pageErrors.serve(host);
			host.serve(
				ControlPlugins,
				(params, _principal, _admitted, self) => ({
					status: constant(status),
					plugins: plugins.list(self, "plugins").value,
					problems: problems.list(self, "problems").value,
					failing: failing.list(self, "failing").value,
					pageErrors: pageErrors.list(self, "page-errors").value,
					marks: constant({ dirty: [], install: [], restart: [], set: true, base: [] }),
					lastApply: constant(null),
					supervised: constant(supervised),
					policy: constant(policy),
					apply: async (args) => {
						calls.record({ contract: ControlPlugins.name, params, method: "apply", args });
						return { seq: 1 };
					},
					restart: async (args) => {
						calls.record({ contract: ControlPlugins.name, params, method: "restart", args });
						return {};
					},
					switch: async () => ({ kind: "delivered", switched: [], sources: [], record: null, states: [] }),
					toApply: constant(0),
					recheck: async () => ({ kind: "applied", seq: 1 }),
					changes: async () => [],
					more: async () => null,
					details: async () => NO_DETAILS,
					file: async () => ({ kind: "none" }) as const,
					topics: async () => ({ topics: [], more: false }),
					...QUIET_SOURCES,
				}),
				{ admit: () => constant(allow({})) },
			);
		},
	};
}

/** Anna's page at Pi, an owner unless `owner` says not, the owner's plugins served by `standIn`. */
async function openedPage(standIn: StandIn | undefined, owner = true): Promise<PageStandIns> {
	const opened = await pageStandIns(
		{
			as: { person: ids.person("anna"), name: "Anna", owner },
			tree: { workspace: pi, kind: ids.kind("pi.things.pi"), name: "Root" },
			builtIns: ["chrome", "commands", "things", "layout", "preferences"],
			serve: [piKeysStandIn(), ...(standIn === undefined ? [] : [standIn])],
		},
		context,
	);
	opened.render(<p />);
	return opened;
}

/** The calls of `method` on the owner's plugins. */
function calls(page: PageStandIns, method: string): readonly unknown[] {
	return page.log.calls.flatMap((call) =>
		call.contract === ControlPlugins.name && call.method === method ? [call.args ?? null] : [],
	);
}

describe("the owner's plugin commands", () => {
	let page: PageStandIns | undefined;

	beforeEach(() => {
		Object.defineProperty(navigator, "platform", { value: "Win32", configurable: true });
	});

	afterEach(async () => {
		const done = page;
		page = undefined;
		try {
			assert.deepEqual(done?.errors, []);
		} finally {
			await done?.close(context);
		}
	});

	it("opens the Plugins page; offers no Apply with nothing to apply, no Restart unsupervised", async () => {
		page = await openedPage(served({ kind: "none" }, false));
		await openMenu(page, "Plugins");
		assert.ok(!menuRows().includes("Apply plugin changes"), menuRows().join(", "));
		assert.ok(!menuRows().includes("Restart server"), menuRows().join(", "));
		await pickRow(page, "Plugins");
		await waitFor(() => assert.ok(page!.history.url.endsWith(PLUGINS_PAGE), page!.history.url));
	});

	it("applies while plugins changed", async () => {
		page = await openedPage(served({ kind: "changed", count: 2 }, false));
		await openMenu(page, "Apply plugin changes");
		await pickRow(page, "Apply plugin changes");
		await waitFor(menuClosed);
		await waitFor(() => assert.deepEqual(calls(page!, "apply"), [{}]));
	});

	it("restarts under a supervisor, asking in the confirm once the menu closed", async () => {
		page = await openedPage(served({ kind: "none" }, true));
		await openMenu(page, "Restart server");
		await pickRow(page, "Restart server");
		const go = await waitFor(() => {
			const found = document.querySelector<HTMLElement>("[data-chrome-restart-confirm] [data-things-confirm-go]");
			assert.ok(found !== null, "the confirm");
			return found;
		});
		menuClosed();
		assert.deepEqual(calls(page, "restart"), [], "nothing restarts before the confirm");
		await page.user.click(go);
		await waitFor(() => assert.deepEqual(calls(page!, "restart"), [{}]));
	});

	// Astra, W1 review: Restart server was offered while the next start would refuse the device policy's file; the chip
	// says a failure first, so the device policy's own state decides.
	it("offers no Restart while the device policy has a problem the next start would refuse", async () => {
		const invalid: PluginsPolicy = { ...NO_POLICY, change: { kind: "invalid", problems: ["/etc/pi/pi.json: bad"] } };
		page = await openedPage(served({ kind: "failed", count: 1 }, true, invalid));
		await openMenu(page, "Plugins");
		assert.ok(!menuRows().includes("Restart server"), menuRows().join(", "));
	});

	it("offers a person who isn't an owner none of them", async () => {
		page = await openedPage(undefined, false);
		await openMenu(page, "Sign out");
		for (const title of ["Plugins", "Apply plugin changes", "Restart server"])
			assert.ok(!menuRows().includes(title), menuRows().join(", "));
	});
});
