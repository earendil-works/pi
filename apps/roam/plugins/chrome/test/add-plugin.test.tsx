// Add plugin on the Plugins page (`add-plugin.tsx`) on page stand-ins, the owner's `pi.control.plugins` served by the
// test (`sources-stand-in.ts`): a lookup shows the preview (its plugins, what they require and how it stands, the trust
// line) and Install installs its ticket, turning on the offered plugins left checked; an install that went through
// closes the sheet, one that wasn't rolled out says why in it; a refusal and a source added already say so and offer no
// Install; an edit of the field takes the preview away; Back closes the sheet; a preview replaced or left in a closed
// sheet has its ticket dropped.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type PluginSourceKey } from "@earendil-works/pi-roam/v1";
import type { SourcePreview } from "@earendil-works/pi-roam/v1/control";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import type { PageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { openPlugins, sourcesStandIn } from "./sources-stand-in.tsx";

/** The preview of `npm:@acme/polls` 1.2.0: Polls requiring Files (on) and Base (off, offered). */
const POLLS: SourcePreview = {
	kind: "ready",
	ticket: "t1",
	// A source key as the base makes it (`sourceKey`), written out.
	source: "npm:@acme/polls" as PluginSourceKey,
	label: "npm:@acme/polls",
	artifact: { kind: "npm", name: "@acme/polls", version: "1.2.0" },
	pinned: false,
	plugins: [
		{
			name: ids.plugin("acme.polls"),
			title: "Polls",
			description: "Collaborative polls in any workspace.",
			version: "1.2.0",
			requires: [
				{ name: ids.plugin("pi.files"), state: "on" },
				{ name: ids.plugin("acme.base"), state: "off" },
			],
		},
	],
	offered: [ids.plugin("acme.base")],
	warnings: [],
};

describe("Add plugin", () => {
	let page: PageStandIns;
	let stand: ReturnType<typeof sourcesStandIn>;

	beforeEach(async () => {
		stand = sourcesStandIn();
		page = await openPlugins(stand, context);
	});

	afterEach(async () => {
		await page.close(context);
	});

	/** Opens Add plugin's sheet and looks `source` up. */
	const lookUp = async (source: string) => {
		await page.user.click(await found("[data-chrome-add-plugin]"));
		await page.user.type(await found("[data-chrome-add-plugin-source]"), source);
		await page.user.click(await found("[data-chrome-add-plugin-look]"));
	};

	it("looks a source up, shows its preview, and installs its ticket with the offered plugins it leaves on", async () => {
		stand.answers.lookUp = async () => POLLS;
		stand.answers.install = async () => ({
			kind: "installed",
			source: POLLS.source,
			label: POLLS.label,
			outcome: { kind: "installed", artifact: POLLS.artifact },
			plugins: [ids.plugin("acme.polls")],
			rollout: { kind: "applied", record: null },
			switched: { kind: "delivered", switched: [], sources: [], record: null },
			restartNeeded: false,
		});
		const at = page.history.index;
		await lookUp("npm:@acme/polls");
		const preview = await found('[data-chrome-add-plugin-preview="npm:@acme/polls"]');
		const text = preview.textContent ?? "";
		for (const said of [
			"npm:@acme/polls, version 1.2.0",
			"Polls 1.2.0",
			"Collaborative polls in any workspace.",
			"Requires pi.files (on)",
			"Requires acme.base (off)",
			"Its server code runs on the server's machine with access to all of this Pi's data.",
		])
			assert.ok(text.includes(said), `the preview says ${said}`);
		assert.deepEqual(stand.calls, [{ method: "lookUp", args: { source: "npm:@acme/polls" } }]);
		await page.user.click(await found("[data-chrome-add-plugin-install]"));
		await waitFor(() => assert.ok(document.querySelector("[data-chrome-add-plugin-sheet]") === null, "closed"));
		await waitFor(() => assert.equal(page.history.index, at));
		assert.deepEqual(stand.calls.at(-1), { method: "install", args: { ticket: "t1", turnOn: ["acme.base"] } });
		assert.deepEqual(page.errors, []);
	});

	it("turns on none of the offered plugins the owner unchecked", async () => {
		stand.answers.lookUp = async () => POLLS;
		stand.answers.install = async () => ({ kind: "refused", why: "the source changed since you looked" });
		await lookUp("npm:@acme/polls");
		await page.user.click(await found('[data-chrome-add-plugin-turn-on="acme.base"]'));
		await page.user.click(await found("[data-chrome-add-plugin-install]"));
		await waitFor(() =>
			assert.ok(
				document
					.querySelector("[data-chrome-add-plugin-sheet]")
					?.textContent?.includes("the source changed since you looked"),
				"a refused install says why, in the sheet",
			),
		);
		assert.deepEqual(stand.calls.at(-1), { method: "install", args: { ticket: "t1", turnOn: [] } });
	});

	it("says why an install isn't running everywhere yet, and keeps the sheet", async () => {
		stand.answers.lookUp = async () => POLLS;
		stand.answers.install = async () => ({
			kind: "installed",
			source: POLLS.source,
			label: POLLS.label,
			outcome: { kind: "installed", artifact: POLLS.artifact },
			plugins: [ids.plugin("acme.polls")],
			rollout: { kind: "owed", record: null, why: "a build failed" },
			switched: null,
			restartNeeded: false,
		});
		await lookUp("npm:@acme/polls");
		await page.user.click(await found("[data-chrome-add-plugin-install]"));
		await waitFor(() =>
			assert.ok(
				document
					.querySelector("[data-chrome-add-plugin-sheet]")
					?.textContent?.includes("Not running everywhere yet: a build failed. Apply to try again."),
			),
		);
	});

	it("says a refusal and a source added already, with no Install", async () => {
		stand.answers.lookUp = async ({ source }) =>
			source === "npm:@acme/polls"
				? { kind: "listed", source: POLLS.source }
				: {
						kind: "refused",
						why: "credentials go in git's credential helper or your ssh agent, never in the source",
					};
		await lookUp("npm:@acme/polls");
		await found("[data-chrome-add-plugin-listed]");
		assert.ok(document.querySelector("[data-chrome-add-plugin-install]") === null);
		const field = await found("[data-chrome-add-plugin-source]");
		await page.user.clear(field);
		await page.user.type(field, "https://ana:tok@github.com/acme/suite");
		await page.user.click(await found("[data-chrome-add-plugin-look]"));
		await waitFor(() =>
			assert.ok(
				document
					.querySelector("[data-chrome-add-plugin-sheet]")
					?.textContent?.includes("credentials go in git's credential helper"),
			),
		);
		assert.ok(document.querySelector("[data-chrome-add-plugin-install]") === null);
	});

	it("takes the preview away once the field says something else, and closes on Back", async () => {
		stand.answers.lookUp = async () => POLLS;
		const at = page.history.index;
		await lookUp("npm:@acme/polls");
		await found("[data-chrome-add-plugin-preview]");
		await page.user.type(await found("[data-chrome-add-plugin-source]"), "@2");
		await waitFor(() => assert.ok(document.querySelector("[data-chrome-add-plugin-preview]") === null));
		assert.ok(document.querySelector("[data-chrome-add-plugin-look]") !== null, "Look up again");
		page.back();
		await waitFor(() => assert.ok(document.querySelector("[data-chrome-add-plugin-sheet]") === null));
		await waitFor(() => assert.equal(page.history.index, at));
		assert.deepEqual(page.errors, []);
	});

	// Astra, ERNDL-1737 review r6 (1): a preview answering after its sheet closed, or a second sheet closed while the
	// first one's cancel was still out, kept its copy for the hour.
	it("drops a preview that answers after its sheet closed, and each closed sheet's ticket while another cancel is out", async () => {
		const a = Promise.withResolvers<SourcePreview>();
		stand.answers.lookUp = async ({ source }) => (source === "npm:a" ? a.promise : { ...POLLS, ticket: source });
		const deleting = Promise.withResolvers<Record<string, never>>();
		stand.answers.cancel = () => deleting.promise;
		await lookUp("npm:a");
		page.back();
		await waitFor(() => assert.ok(document.querySelector("[data-chrome-add-plugin-sheet]") === null));
		await lookUp("npm:b");
		await found("[data-chrome-add-plugin-preview]");
		page.back();
		await waitFor(() => assert.deepEqual(cancels(), ["npm:b"]));
		await lookUp("npm:c");
		await found("[data-chrome-add-plugin-preview]");
		page.back();
		// Not held back by b's cancel, still out.
		await waitFor(() => assert.deepEqual(cancels(), ["npm:b", "npm:c"]));
		a.resolve({ ...POLLS, ticket: "late" });
		// Dropped on arrival: its sheet had ended.
		await waitFor(() => assert.deepEqual(cancels(), ["npm:b", "npm:c", "late"]));
		deleting.resolve({});
		assert.deepEqual(page.errors, []);
	});

	// Astra, ERNDL-1737 review r8: a closed sheet's late preview waited for the next sheet to close.
	it("declines a preview answering after its sheet closed at once, while another sheet shows", async () => {
		const a = Promise.withResolvers<void>();
		stand.answers.lookUp = async ({ source }) => {
			if (source === "npm:a") await a.promise;
			return { ...POLLS, ticket: source };
		};
		await lookUp("npm:a");
		page.back();
		await waitFor(() => assert.ok(document.querySelector("[data-chrome-add-plugin-sheet]") === null));
		await page.user.click(await found("[data-chrome-add-plugin]"));
		await found("[data-chrome-add-plugin-source]");
		a.resolve();
		// Before the sheet shown now closes.
		await waitFor(() => assert.deepEqual(cancels(), ["npm:a"]));
		assert.ok(document.querySelector("[data-chrome-add-plugin-sheet]") !== null);
		assert.deepEqual(page.errors, []);
	});

	// Astra, ERNDL-1737 review r7: a double press queued behind a close opened two openings; the shown one's preview was
	// never declined, since the other one's end ran.
	it("declines the shown preview on Back after a double press waited behind a close", async () => {
		stand.answers.lookUp = async ({ source }) => ({ ...POLLS, ticket: source });
		await page.user.click(await found("[data-chrome-add-plugin]"));
		await found("[data-chrome-add-plugin-source]");
		// The close's traversal held, as a real one on its way: the presses wait behind it.
		const navigation = window.navigation!;
		const real = navigation.traverseTo;
		const gate = Promise.withResolvers<void>();
		navigation.traverseTo = (key, options) => {
			// The held traversal's own entry once it commits.
			const committed = gate.promise.then(
				() => real.call(navigation, key, options).committed as Promise<NavigationHistoryEntry>,
			);
			return { committed, finished: committed };
		};
		try {
			await page.user.click(await found("[data-sheet-close]"));
			await waitFor(() => assert.ok(document.querySelector("[data-chrome-add-plugin-source]") === null));
			await page.user.dblClick(await found("[data-chrome-add-plugin]"));
		} finally {
			navigation.traverseTo = real;
			gate.resolve();
		}
		await page.user.type(await found("[data-chrome-add-plugin-source]"), "npm:a");
		await page.user.click(await found("[data-chrome-add-plugin-look]"));
		await found("[data-chrome-add-plugin-install]");
		page.back();
		await waitFor(() => assert.deepEqual(cancels(), ["npm:a"]));
		assert.deepEqual(page.errors, []);
	});

	// Astra, ERNDL-1737 review r6 (2): the field edited back to a replaced preview's text offered its cancelled ticket.
	it("never offers a replaced preview again, also once the field says its text again", async () => {
		const ab = Promise.withResolvers<SourcePreview>();
		stand.answers.lookUp = async ({ source }) => (source === "npm:a" ? { ...POLLS, ticket: "a" } : ab.promise);
		await lookUp("npm:a");
		await found("[data-chrome-add-plugin-install]");
		const field = await found("[data-chrome-add-plugin-source]");
		await page.user.type(field, "b");
		await page.user.click(await found("[data-chrome-add-plugin-look]"));
		await waitFor(() => assert.deepEqual(cancels(), ["a"]));
		await page.user.click(field);
		await page.user.keyboard("{End}{Backspace}");
		assert.equal((field as HTMLInputElement).value, "npm:a");
		assert.ok(document.querySelector("[data-chrome-add-plugin-install]") === null, "no Install for the cancelled a");
		ab.resolve({ ...POLLS, ticket: "ab" });
		assert.ok(!stand.calls.some(({ method }) => method === "install"));
		assert.deepEqual(page.errors, []);
	});

	/** The tickets cancelled so far, in order. */
	const cancels = () =>
		stand.calls.flatMap(({ method, args }) => (method === "cancel" ? [(args as { ticket: string }).ticket] : []));

	// Design §2.3 (Opus, ERNDL-1737 5a/5b review S3): a declined preview's copy waited for its hour.
	it("drops the ticket of a preview it replaces or the sheet closes on, never one it installed", async () => {
		let lookups = 0;
		stand.answers.lookUp = async () => ({ ...POLLS, ticket: `t${++lookups}` });
		await lookUp("npm:@acme/polls");
		await found("[data-chrome-add-plugin-preview]");
		await page.user.type(await found("[data-chrome-add-plugin-source]"), "@2");
		await page.user.click(await found("[data-chrome-add-plugin-look]"));
		await waitFor(() =>
			assert.deepEqual(stand.calls.at(-1), { method: "lookUp", args: { source: "npm:@acme/polls@2" } }),
		);
		page.back();
		await waitFor(() => assert.deepEqual(stand.calls.at(-1), { method: "cancel", args: { ticket: "t2" } }));
		assert.deepEqual(
			stand.calls.map(({ method }) => method),
			["lookUp", "cancel", "lookUp", "cancel"],
		);
		assert.deepEqual(stand.calls[1], { method: "cancel", args: { ticket: "t1" } });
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
