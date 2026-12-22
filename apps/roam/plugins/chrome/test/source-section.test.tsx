// The plugin sources on the Plugins page (`source-section.tsx`, `plugins-page.tsx`, the plugin's view `plugin-view.tsx`)
// on page stand-ins, the owner's `pi.control.plugins` served by the test (`sources-stand-in.tsx`): a plugin's row says
// its source's update; its view's Source section says the source, its version, where it is listed and the other plugins
// it holds, offers Update to what the check found (what it couldn't do a notice, staying after its offer went), and
// Remove (asking first, naming the plugins that stop) only for a source added here; removed from the view, the page goes
// back to the list, where the plugins needing the removed source's stay as a notice until dismissed; What's new says the
// version an update replaced and the CHANGELOG's entries above its heading (all of it, saying so, without one); a
// file's and the device policy's sources say where they are listed, with no Remove; a source with no plugin to show it
// has a row of its own, its sheet offering Retry after a failure, Back closing it; what is asked differs from what runs
// says so; Update all shows while updates exist; Check for updates says its last run and runs one; Check automatically
// turns, and is read only while pi.json sets it.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import type { PageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import {
	NEVER_CHECKED,
	NOTHING_CHANGED,
	openPlugins,
	pluginEntry,
	pluginViewAt,
	sourceRow,
	sourcesStandIn,
} from "./sources-stand-in.tsx";

/** An update check that found 1.3.0. */
const FOUND = {
	checkedAt: ids.epochMs(1_000),
	result: {
		kind: "available",
		to: { kind: "npm", name: "@acme/polls", version: "1.3.0" },
		blocked: null,
	},
} as const;

describe("the Plugins page's plugin sources", () => {
	let page: PageStandIns;
	let stand: ReturnType<typeof sourcesStandIn>;

	beforeEach(async () => {
		stand = sourcesStandIn();
		stand.plugins.set([
			pluginEntry("npm-acmepolls-aaaaaaaaaaaaa/polls", "acme.polls", "Polls"),
			pluginEntry("npm-acmepolls-aaaaaaaaaaaaa/stats", "acme.stats", "Stats"),
		]);
		stand.sources.set([sourceRow("npm:@acme/polls", ["acme.polls", "acme.stats"], { update: FOUND })]);
		page = await openPlugins(stand, context);
	});

	afterEach(async () => {
		await page.close(context);
	});

	/** The Source section of `plugin`'s view, opened from its row's ⋯ (the row's press turns its switch). */
	const sectionOf = async (plugin: string) => {
		await page.user.click((await found(`[data-chrome-plugin="${plugin}"]`)).closest("li")!.querySelector("a")!);
		return found("[data-chrome-source]");
	};

	it("says a plugin's update on its row, and its source, version, listing and other plugins in its section", async () => {
		await waitFor(() =>
			assert.ok(
				document
					.querySelector('[data-chrome-plugin="npm-acmepolls-aaaaaaaaaaaaa/polls"]')
					?.closest("li")
					?.textContent?.includes("Update available: 1.3.0"),
			),
		);
		await page.user.click(
			(await found('[data-chrome-plugin="npm-acmepolls-aaaaaaaaaaaaa/polls"]')).closest("li")!.querySelector("a")!,
		);
		const section = await found("[data-chrome-source]");
		const text = section.textContent ?? "";
		for (const said of [
			"npm:@acme/polls",
			"1.2.0",
			"Added here",
			"Follows its source",
			"Also from this source: acme.stats",
			"Update available: 1.3.0",
		])
			assert.ok(text.includes(said), `the section says ${said}: ${text}`);
		await page.user.click(await found('[data-chrome-source-act="update"]'));
		await waitFor(() =>
			assert.deepEqual(stand.calls.at(-1), { method: "update", args: { source: "npm:@acme/polls" } }),
		);
		assert.deepEqual(page.errors, []);
	});

	it("names an installed plugin's source on its row in Yours, before its description", async () => {
		stand.sources.set([sourceRow("npm:@acme/polls", ["acme.polls", "acme.stats"])]);
		const row = (await found('[data-chrome-plugin="npm-acmepolls-aaaaaaaaaaaaa/polls"]')).closest("li")!;
		await waitFor(() => assert.ok(row.textContent?.includes("npm:@acme/polls · "), row.textContent ?? ""));
		assert.equal(row.closest("[data-chrome-plugins-group]")?.getAttribute("data-chrome-plugins-group"), "yours");
		assert.deepEqual(page.errors, []);
	});

	// Astra, ERNDL-1737 final review (10): the update's owed rollout was said under its button, gone with its offer.
	it("keeps what an update couldn't do as a notice once its offer went with the update", async () => {
		const to = { kind: "npm", name: "@acme/polls", version: "1.3.0" } as const;
		stand.answers.update = async () => {
			stand.sources.set([sourceRow("npm:@acme/polls", ["acme.polls", "acme.stats"], { running: to })]);
			return {
				...NOTHING_CHANGED,
				sources: [
					{
						source: sourceRow("npm:@acme/polls", []).source,
						label: "npm:@acme/polls",
						outcome: { kind: "updated", from: { ...to, version: "1.2.0" }, to },
					},
				],
				rollout: { kind: "owed", record: null, why: "the build failed" },
			};
		};
		await sectionOf("npm-acmepolls-aaaaaaaaaaaaa/polls");
		await page.user.click(await found('[data-chrome-source-act="update"]'));
		await waitFor(() => assert.ok(document.querySelector('[data-chrome-source-act="update"]') === null));
		const notice = await found("[data-chrome-source-notice]");
		assert.ok(notice.textContent?.includes("the build failed"), notice.textContent ?? "");
		assert.deepEqual(page.errors, []);
	});

	it("removes a source added here after asking, naming the plugins that stop; who needed them stays as a notice", async () => {
		stand.answers.removeSource = async () => ({
			...NOTHING_CHANGED,
			sources: [
				{ source: sourceRow("npm:@acme/polls", []).source, label: "npm:@acme/polls", outcome: { kind: "removed" } },
			],
			neededBy: [{ plugin: ids.plugin("acme.charts"), requires: ids.plugin("acme.polls") }],
			rollout: { kind: "applied", record: null },
		});
		await sectionOf("npm-acmepolls-aaaaaaaaaaaaa/polls");
		await page.user.click(await found('[data-chrome-source-act="remove"]'));
		const confirm = await found('[data-chrome-source-remove-confirm="npm:@acme/polls"]');
		assert.ok(confirm.textContent?.includes("Remove npm:@acme/polls?"));
		assert.ok(confirm.textContent?.includes("Its plugins (acme.polls and acme.stats) stop. Their data is kept."));
		await page.user.click(await found("[data-things-confirm-go]"));
		await waitFor(() =>
			assert.deepEqual(stand.calls.at(-1), { method: "removeSource", args: { source: "npm:@acme/polls" } }),
		);
		stand.plugins.set([]);
		stand.sources.set([]);
		const notice = await found("[data-chrome-source-notice]");
		assert.ok(notice.textContent?.includes("acme.charts needs acme.polls"));
		await page.user.click(await found("[data-chrome-source-notice-dismiss]"));
		await waitFor(() => assert.ok(document.querySelector("[data-chrome-source-notice]") === null));
		assert.deepEqual(page.errors, []);
	});

	it("says where a pi.json's and the device policy's sources are listed, and offers no Remove for them", async () => {
		const file = "/home/ana/.config/pi/server/default/pi.json";
		stand.sources.set([
			sourceRow("npm:@acme/polls", ["acme.polls", "acme.stats"], {
				listing: { layer: "file", file, shadows: ["app"] },
				pinned: true,
			}),
		]);
		const section = await sectionOf("npm-acmepolls-aaaaaaaaaaaaa/polls");
		await waitFor(() => assert.ok(section.textContent?.includes(`Listed in ${file} · also added here`)));
		assert.ok(section.textContent?.includes("Pinned"));
		assert.ok(document.querySelector('[data-chrome-source-act="remove"]') === null, "the file's to edit");
		stand.sources.set([
			sourceRow("npm:@acme/polls", ["acme.polls", "acme.stats"], {
				listing: { layer: "admin", file: "/etc/pi/pi.json", shadows: [] },
			}),
		]);
		await waitFor(() =>
			assert.ok(document.querySelector("[data-chrome-source]")?.textContent?.includes("Required by device policy")),
		);
		assert.ok(document.querySelector('[data-chrome-source-act="remove"]') === null, "the device policy's");
	});

	it("shows a source with no plugin in a row of its own atop its group, its sheet offering Retry; Back closes it", async () => {
		stand.sources.set([
			sourceRow("npm:@acme/tools", [], {
				running: null,
				state: { kind: "failed", why: "offline", at: ids.epochMs(1_000) },
			}),
			sourceRow("dir:/home/ana/mine", [], { running: null, state: { kind: "missing" } }),
		]);
		const row = await found('[data-chrome-source-row="npm:@acme/tools"]');
		assert.ok(row.textContent?.includes("Couldn't install: offline"));
		// npm, git and an owner's folder alike in Yours: the group their plugins will have.
		const groupOf = (element: Element) =>
			element.closest("[data-chrome-plugins-group]")?.getAttribute("data-chrome-plugins-group");
		assert.equal(groupOf(row), "yours");
		assert.equal(groupOf(await found('[data-chrome-source-row="dir:/home/ana/mine"]')), "yours");
		const at = page.history.index;
		await page.user.click(row);
		await found('[data-chrome-source="npm:@acme/tools"]');
		await page.user.click(await found('[data-chrome-source-act="retry"]'));
		await waitFor(() =>
			assert.deepEqual(stand.calls.at(-1), { method: "retrySource", args: { source: "npm:@acme/tools" } }),
		);
		page.back();
		await waitFor(() => assert.ok(document.querySelector("[data-chrome-source]") === null));
		await waitFor(() => assert.equal(page.history.index, at));
		assert.deepEqual(page.errors, []);
	});

	it("says what's new since the version an update replaced: the CHANGELOG above its heading, else all of it", async () => {
		const folder = "npm-acmepolls-aaaaaaaaaaaaa/polls";
		stand.sources.set([
			sourceRow("npm:@acme/polls", ["acme.polls", "acme.stats"], {
				boundary: [{ plugin: ids.plugin("acme.polls"), version: "1.1.0" }],
			}),
		]);
		stand.changelogs.set(folder, {
			kind: "text",
			text: "# Changelog\n\n## [1.2.0]\n\n- Votes are anonymous\n\n## [1.1.0]\n\n- First release\n",
		});
		await page.close(context);
		page = await openPlugins(stand, context, pluginViewAt("acme.polls"));
		const news = await found('[data-chrome-source-whats-new="1.1.0"]');
		await waitFor(() => assert.ok(news.textContent?.includes("Votes are anonymous"), news.textContent ?? ""));
		assert.ok(news.textContent?.includes("Updated from 1.1.0"));
		assert.ok(!news.textContent?.includes("First release"), "only the entries above its heading");
		stand.changelogs.set(folder, { kind: "text", text: "# Changelog\n\n- Votes are anonymous\n" });
		await page.close(context);
		page = await openPlugins(stand, context, pluginViewAt("acme.polls"));
		await waitFor(() =>
			assert.ok(
				document
					.querySelector("[data-chrome-source-whats-new]")
					?.textContent?.includes("The changelog has no entry for the earlier version, so all of it is shown."),
			),
		);
		assert.deepEqual(page.errors, []);
	});

	it("says what is asked for when it differs from what runs", async () => {
		stand.sources.set([
			sourceRow("npm:@acme/polls", ["acme.polls", "acme.stats"], {
				wanted: { kind: "npm", name: "@acme/polls", version: "1.3.0" },
			}),
		]);
		const section = await sectionOf("npm-acmepolls-aaaaaaaaaaaaa/polls");
		await waitFor(() => assert.ok(section.textContent?.includes("Requested 1.3.0, running 1.2.0")));
	});

	it("offers Update all while updates exist, and says what it couldn't do", async () => {
		stand.answers.update = async () => ({
			...NOTHING_CHANGED,
			sources: [
				{
					source: sourceRow("npm:@acme/polls", []).source,
					label: "npm:@acme/polls",
					outcome: { kind: "failed", why: "npm pack failed (exit 1)" },
				},
			],
		});
		const all = await found("[data-chrome-plugins-update-all]");
		assert.equal(all.textContent, "Update all (1)");
		await page.user.click(all);
		await waitFor(() => assert.deepEqual(stand.calls.at(-1), { method: "update", args: {} }));
		await waitFor(() =>
			assert.ok(
				document
					.querySelector("[data-chrome-source-notice]")
					?.textContent?.includes("npm:@acme/polls: npm pack failed (exit 1)"),
			),
		);
		stand.sources.set([sourceRow("npm:@acme/polls", ["acme.polls", "acme.stats"])]);
		await waitFor(() => assert.ok(document.querySelector("[data-chrome-plugins-update-all]") === null));
	});

	it("keeps a failed check above the automatic switch and clears it on retry", async () => {
		stand.answers.checkUpdates = async () => {
			throw new Error("offline");
		};
		const button = await found("[data-chrome-plugins-check] button");
		await page.user.click(button);
		const error = await found("[data-chrome-plugins-sources] [data-error-line]");
		assert.ok(error.nextElementSibling?.querySelector("[data-chrome-plugins-automatic]"));
		stand.answers.checkUpdates = async () => [];
		await page.user.click(button);
		await waitFor(() => assert.ok(!error.isConnected));
	});

	it("checks for updates by hand, says its last run, and turns the automatic checks unless pi.json sets them", async () => {
		const check = await found("[data-chrome-plugins-check]");
		assert.ok(check.textContent?.includes("Not checked yet"));
		const button = await found("[data-chrome-plugins-check] button");
		assert.equal(button.textContent, "Check now");
		assert.equal(check.tagName, "DIV", "the last check is a status, not a navigation target");
		await page.user.click(button);
		await waitFor(() => assert.deepEqual(stand.calls.at(-1), { method: "checkUpdates", args: {} }));
		stand.updates.set({ ...NEVER_CHECKED, running: true });
		await waitFor(() =>
			assert.ok(document.querySelector("[data-chrome-plugins-check]")?.textContent?.includes("Checking…")),
		);
		assert.equal(button.getAttribute("aria-busy"), "true");
		assert.ok(check.textContent?.includes("Not checked yet"), "the last result stays while checking");
		await page.user.click(await found("[data-chrome-plugins-automatic]"));
		await waitFor(() => assert.deepEqual(stand.calls.at(-1), { method: "setAutomatic", args: { on: false } }));
		const file = "/home/ana/.config/pi/server/default/pi.json";
		stand.updates.set({ ...NEVER_CHECKED, setIn: file });
		await waitFor(() =>
			assert.ok(document.querySelector("[data-chrome-plugins-sources]")?.textContent?.includes(`Set in ${file}`)),
		);
		const automatic = await found("[data-chrome-plugins-automatic]");
		assert.ok(automatic.hasAttribute("data-disabled") || automatic.getAttribute("aria-disabled") === "true");
		assert.deepEqual(page.errors, []);
	});
});

/** The element `selector` finds, once it is there. */
function found(selector: string): Promise<HTMLElement> {
	return waitFor(() => {
		const element = document.querySelector<HTMLElement>(selector);
		assert.ok(element !== null, `${selector} is there`);
		return element;
	});
}
