// What the config files fix on a seeded kind's thing (`file-policy-lines.tsx`, target §4 "Device policy: a seeded
// kind's values and locks", §18) on page stand-ins (`things-stand-ins.tsx`: the things probe; the prompt plugin's
// AGENTS.md files as the seeded kind), at both widths: the seed of a locked kind seen from Team has the 🔒 line worded
// by the lock's layer and no Hide switch, its row's sheet neither Hide nor a hide note; the seed with unlocked values
// from a file has the hint naming them, and its Hide switch.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type FilePolicyRow } from "@earendil-works/pi-roam/v1";
import { AgentsFilesKind } from "@earendil-works/pi-roam/v1/prompt";
import { DESKTOP, ids, PHONE } from "@earendil-works/pi-roam/v1/testing";
import type { PageStandIns, StandInPlace } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { PI, PLACE, TEAM, thingsProbe } from "./things-stand-ins.tsx";

const files = ids.thing("files", AgentsFilesKind);

/** Pi with its AGENTS.md files > Team, where the reader may hide things. */
const TREE: StandInPlace = {
	workspace: PI,
	kind: ids.kind("pi.things.pi"),
	name: "Root",
	things: [{ thing: files, kind: AgentsFilesKind.name, name: "AGENTS.md files", ticks: ["read"] }],
	children: [{ workspace: TEAM, kind: PLACE, name: "Team", ticks: ["move", "rename", "hide"] }],
};

/** The AGENTS.md files locked by `by`, in force. */
const locked = (by: "pi" | "admin"): FilePolicyRow => ({
	kind: AgentsFilesKind.name,
	seed: files,
	lock: { by, fields: ["serverGlobal", "machineGlobal", "workingFolder"], state: "inForce" },
	defaults: [],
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

/** The probe `probe` at Team with `params`, `filePolicy` what the files fix. */
async function opened(
	probe: string,
	params: Readonly<Record<string, string>>,
	filePolicy: readonly FilePolicyRow[],
	viewport: typeof PHONE,
): Promise<PageStandIns> {
	await closed();
	page = await thingsProbe(probe, params, {
		tree: TREE,
		kinds: [AgentsFilesKind],
		builtIns: ["prompt", "mentions", "transcript", "preferences"],
		filePolicy,
		answers: () => null,
		viewport,
	});
	return page;
}

describe("a seeded kind's thing the config files fix, on stand-ins", () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";
		it(`has the lock's line by its layer and no Hide on its face from Team (${form})`, async () => {
			await opened("settings-thing", { t: files }, [locked("pi")], viewport);
			const line = await present("[data-things-policy-line]");
			assert.deepEqual([line.getAttribute("data-things-policy-line"), line.textContent], ["pi", "Set in pi.json"]);
			await present("[data-things-where-it-lives]");
			assert.ok(document.querySelector("[data-things-hide]") === null, "no Hide on a lock's seed");
			await opened("settings-thing", { t: files }, [locked("admin")], viewport);
			await waitFor(() =>
				assert.equal(document.querySelector("[data-things-policy-line]")?.textContent, "Set by device policy"),
			);
		});

		it(`offers no Hide in its row's sheet, nor a hide note (${form})`, async () => {
			await opened("settings", {}, [locked("pi")], viewport);
			await page!.user.click(await present(`[data-things-row-more="${files}"]`));
			const sheet = await present(`[data-things-thing-sheet="${files}"]`);
			assert.ok(sheet.querySelector("[data-things-row-hide]") === null, "no Hide here");
			assert.ok(!(sheet.textContent ?? "").includes("Disabled here"), "no hide note");
		});

		it(`names the unlocked values a file sets, its Hide switch kept (${form})`, async () => {
			const defaults: FilePolicyRow = {
				kind: AgentsFilesKind.name,
				seed: files,
				lock: null,
				defaults: [
					{ field: "serverGlobal", by: "pi" },
					{ field: "workingFolder", by: "pi" },
				],
			};
			await opened("settings-thing", { t: files }, [defaults], viewport);
			await waitFor(() =>
				assert.equal(
					document.querySelector('[data-things-policy-defaults="pi"]')?.textContent,
					"Default from pi.json: serverGlobal and workingFolder",
				),
			);
			await present(`[data-things-hide="${files}"]`);
			assert.ok(document.querySelector("[data-things-policy-line]") === null, "no lock line");
		});
	}
});
