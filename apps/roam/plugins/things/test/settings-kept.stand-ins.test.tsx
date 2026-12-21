// A kept thing's Settings (target §8 "Kept things") on page stand-ins (`things-stand-ins.tsx`: the things probe; the
// fixed probe's badge kind as a kind with a page), at both widths: its face in Pi with Rename and no Move or Delete,
// though the reader holds Move there, and the lock line saying where it is set, worded by its layer (this Pi's file, the
// machine's administrator); its row offering Rename and no Move or Delete, the phone sheet repeating the line; a bare row
// (the reader not let in on it, a manager) offers no ⋯ at all. A kind's Settings part (the kept probe's gauge) gets `kept`,
// and follows a change of its layer in place.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type KeptFrom, type PluginName } from "@earendil-works/pi-roam/v1";
import { DESKTOP, ids, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, standIn } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { BadgeKind } from "../../../test/plugins/fixed-probe/contract.ts";
import fixedProbe from "../../../test/plugins/fixed-probe/web.tsx";
import { GaugeKind } from "../../../test/plugins/kept-probe/contract.ts";
import keptProbe from "../../../test/plugins/kept-probe/web.tsx";
import { FACE } from "./share-page.ts";
import { PI, thingsProbe } from "./things-stand-ins.tsx";

const linear = ids.thing("linear", BadgeKind);
const bare = ids.thing("bare", BadgeKind);
const gauge = ids.thing("gauge", GaugeKind);
const plain = ids.thing("plain", GaugeKind);

/** Kept by the mcp plugin from `layer`'s `mcp.json`. */
const keptFrom = (layer: KeptFrom["layer"]): KeptFrom => ({
	keeper: "pi.mcp" as PluginName,
	layer,
	file: "mcp.json",
});

let page: PageStandIns | undefined;

afterEach(() => closed());

/** Closes the case's page once it reported no error. */
async function closed(): Promise<void> {
	const opened = page;
	page = undefined;
	if (opened === undefined) return;
	try {
		assert.deepEqual(opened.errors, []);
	} finally {
		await opened.close(context);
	}
}

/** The element `selector` finds, once there. */
function present(selector: string): Promise<HTMLElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLElement>(selector);
		assert.ok(found !== null, `${selector} there`);
		return found;
	});
}

/**
 * The probe's `probe` page at Pi with `params`: Pi with an Editor's ticks (Rename, Move, Hide), its kept badge from
 * `layer`'s file let in, and a kept one the reader isn't let in on; the case's page before it closed first.
 */
async function probe(
	name: string,
	params: Readonly<Record<string, string>>,
	layer: KeptFrom["layer"],
	viewport: typeof PHONE,
): Promise<PageStandIns> {
	await closed();
	page = await thingsProbe(name, params, {
		w: PI,
		tree: {
			workspace: PI,
			kind: ids.kind("pi.things.pi"),
			name: "Root",
			ticks: ["rename", "move", "hide"],
			things: [
				{ thing: linear, kind: BadgeKind.name, name: "Linear", ticks: ["use"], kept: keptFrom(layer) },
				{ thing: bare, kind: BadgeKind.name, name: "Docs", kept: keptFrom(layer) },
				{ thing: gauge, kind: GaugeKind.name, name: "Gauge", ticks: ["use"], kept: keptFrom(layer) },
				{ thing: plain, kind: GaugeKind.name, name: "Plain", ticks: ["use"] },
			],
		},
		kinds: [BadgeKind, GaugeKind],
		// The gauge's objects, which its Settings part holds.
		serve: [standIn(GaugeKind, () => ({}))],
		facets: [
			{ name: "fixed-probe", facet: fixedProbe },
			{ name: "kept-probe", facet: keptProbe },
		],
		answers: () => null,
		viewport,
	});
	return page;
}

/** The kept line: its layer and words. */
const line = () => {
	const found = document.querySelector('[data-things-manage-note="kept"][data-things-kept-line]');
	return found === null ? undefined : { layer: found.getAttribute("data-things-kept-line"), text: found.textContent };
};

describe("a kept thing's Settings on stand-ins", () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";
		it(`has Rename and no Move or Delete, its line saying this Pi's file sets it (${form})`, async () => {
			await probe("settings-thing", { t: linear }, "pi", viewport);
			await present("[data-things-head] [data-things-rename-open]");
			await waitFor(() =>
				assert.deepEqual(line(), {
					layer: "pi",
					text: "Set in this Pi's mcp.json. Edit the file to change or remove it.",
				}),
			);
			for (const absent of ["[data-things-delete]", "[data-things-move-open]"])
				assert.ok(document.querySelector(absent) === null, `no ${absent}`);
		});

		it(`words its line by the machine's administrator's file (${form})`, async () => {
			await probe("settings-thing", { t: linear }, "admin", viewport);
			await waitFor(() =>
				assert.deepEqual(line(), { layer: "admin", text: "Set by this machine's administrator in mcp.json." }),
			);
			for (const absent of ["[data-things-delete]", "[data-things-move-open]"])
				assert.ok(document.querySelector(absent) === null, `no ${absent}`);
		});

		it(`offers Rename and no Move or Delete on its row, and no ⋯ on a bare row (${form})`, async () => {
			await probe("settings", {}, "pi", viewport);
			await page!.user.click(await present(`${FACE} [data-things-kind-group="${BadgeKind.name}"]`));
			const actions = viewport.phone
				? `[data-things-thing-sheet="${linear}"]`
				: `[data-things-row-menu="${linear}"]`;
			await page!.user.click(await present(`${FACE} [data-things-row-more="${linear}"]`));
			await present(`${actions} [data-things-row-rename="${linear}"]`);
			for (const absent of ["[data-things-row-move]", "[data-things-row-delete]"])
				assert.ok(document.querySelector(`${actions} ${absent}`) === null, `no ${absent}`);
			const text = document.querySelector(actions)?.textContent ?? "";
			const note = /Set in this Pi's mcp\.json\. Edit the file to change or remove it\./;
			if (viewport.phone) assert.match(text, note, "the sheet repeats the note");
			else assert.doesNotMatch(text, note, "the quick menu shows only actions");
			// The bare row: a manager's Move is no action on a kept thing, so it has no ⋯.
			await present(`${FACE} [data-things-kind-item="${bare}"]`);
			assert.ok(document.querySelector(`${FACE} [data-things-row-more="${bare}"]`) === null, "no ⋯ on the bare row");
		});

		it(`gives its kind's Settings part \`kept\`, which follows its layer in place (${form})`, async () => {
			await probe("settings-thing", { t: gauge }, "pi", viewport);
			const part = await present("[data-kept-probe-part]");
			assert.equal(part.getAttribute("data-kept-probe-part"), "pi");
			page!.behavior.setKept(gauge, keptFrom("admin"));
			await waitFor(() => assert.equal(part.getAttribute("data-kept-probe-part"), "admin"));
			assert.ok(document.querySelector("[data-kept-probe-part]") === part, "the same part, changed in place");
			await probe("settings-thing", { t: plain }, "pi", viewport);
			assert.equal((await present("[data-kept-probe-part]")).getAttribute("data-kept-probe-part"), "");
		});
	}
});
