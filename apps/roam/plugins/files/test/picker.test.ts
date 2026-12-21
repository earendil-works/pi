// The folder and file pickers (`picker.tsx`, ERNDL-1438) in a browser on a real server, through the picker probe (a
// form's caller of the `FolderPicker` and `FilePicker` tokens): on a phone the folder picker's sheet lists only folders
// and picks the folder shown, its Use visible; a person without Use on the machine there is refused in the picker.
// Every other rule of the pickers runs on page stand-ins over a machine's tree (`picker-stand-ins.test.tsx`).
// Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type MachineId, MachineV1, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import {
	BROWSER_SKIP,
	DESKTOP,
	ids,
	owner as machineOwner,
	type OpenedPage,
	openPage,
	PHONE,
	Place,
	SHOTS,
	TEST_PLACES,
	thingsStore,
	type Viewport,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { recordFrames } from "../../../test/page-tools.ts";
import { eventually } from "../../../test/until.ts";

/** The picker probe (paths from `apps/roam`). */
const PROBE = "test/plugins/picker-probe";

/** Who writes the world's rows. */
const BY = { kind: "plugin", plugin: ids.plugin("test.maker") } as const;

/** Where a picker is asked to open: at `start` when given, from `workspace` (Pi by default). */
type Asked = { readonly start?: string; readonly workspace?: WorkspaceId };

/** A picker's page: Pi, Team (Kim an editor there for `noUse`), This device, and how to open a picker. */
type World = {
	readonly page: OpenedPage;
	readonly pi: WorkspaceId;
	readonly team: WorkspaceId;
	readonly device: MachineId;
	/** Asks the probe for the `pick` picker on This device from `workspace` (Pi by default), at `start` when given. */
	ask(pick: "folder" | "file", options?: Asked): Promise<void>;
	/** `ask`, then waits until the picker shows. */
	open(pick: "folder" | "file", options?: Asked): Promise<void>;
	/** What the probe was handed by the last pick (a pick runs in its click's handler), or `null` without one. */
	picked(): Promise<string | null>;
	/** Waits until the picker shows `folder` listed. */
	at(folder: string): Promise<void>;
	close(): Promise<void>;
};

/** Opens a page at `viewport` signed in as the machine's owner, or as Kim without Use on This device, with the picker probe. */
async function pickerWorld(viewport: Viewport, role: "owner" | "noUse" = "owner"): Promise<World> {
	let pi = ids.workspace("");
	let team = ids.workspace("");
	const page = await openPage(
		{
			plugins: [TEST_PLACES, PROBE],
			viewport,
			as: (server, ctx) =>
				server.host.root(async (rctx) => {
					const store = await thingsStore(server.host, rctx);
					pi = store.pi;
					team = await store.makeWorkspace(
						{ kind: Place.name, workspace: pi, name: "Team", input: {}, by: BY },
						ctx,
					);
					const owner = (await machineOwner(server, ctx)).person;
					if (role === "owner") return { kind: "person", person: owner, name: "Anna" } as const;
					// Kim: an editor of Team, her role on This device there none (no Use).
					const { link } = await store.createInvite(
						{ workspace: team, role: "editor", by: { kind: "person", person: owner } },
						ctx,
					);
					const redeemed = await store.redeemInvite({ link, name: "Kim" }, ctx);
					if (redeemed.kind !== "made") throw new Error(`an invite redeemed as ${redeemed.kind}`);
					const one = await rctx.get(OneThing, { kind: ThisDevice.name });
					const device = await until(one.thing, (id) => id !== "", within("This device", ctx));
					const party = { kind: "person", person: redeemed.person } as const;
					await store.setRole({ workspace: pi, thing: device, party, role: "none", source: BY, by: BY }, ctx);
					return { kind: "person", person: redeemed.person, name: "Kim" } as const;
				}, ctx),
		},
		context,
	);
	const ref = await page.server.host.get(OneThing, { kind: ThisDevice.name }, context);
	const device = ids.thing(await until(ref.thing, (id) => id !== "", within("This device", context)), MachineV1);
	const { browser } = page;
	await recordFrames(page);
	await page.open(role === "owner" ? `/w/${pi}` : `/w/${pi}/${team}`);
	await browser.wait(`document.documentElement.dataset.pickerProbe !== undefined`);
	const world: World = {
		page,
		pi,
		team,
		device,
		ask: async (pick, options = {}) => {
			const detail = { pick, workspace: options.workspace ?? pi, machine: device, start: options.start };
			await browser.evaluate(
				`window.dispatchEvent(new CustomEvent("picker-probe.open", { detail: ${JSON.stringify(detail)} }))`,
			);
		},
		open: async (pick, options = {}) => {
			await world.ask(pick, options);
			await browser.wait(`document.querySelector('[data-files-picker="${pick}"]') !== null`);
		},
		picked: () => browser.evaluate<string | null>(`document.documentElement.dataset.pickerProbePicked ?? null`),
		at: (folder) =>
			browser.wait(
				`document.querySelector('[data-files-picker-at=${JSON.stringify(folder)}] [data-files-rows]') !== null`,
			),
		close: () => page.close(context),
	};
	return world;
}

/** The names of the entries the picker lists now, in order. */
function listed(w: World): Promise<readonly string[]> {
	return w.page.browser.evaluate(
		`[...document.querySelectorAll("[data-files-entry]")].map((row) => row.dataset.filesEntry)`,
	);
}

/**
 * Asserts that the picker lists `names`, in order, once its rows are drawn: the folder's rows come a moment after its
 * place shows (they render as the listing answers), so a read right away may see none yet.
 */
async function lists(w: World, names: readonly string[], message?: string): Promise<void> {
	const same = (now: readonly string[]) => now.length === names.length && now.every((name, at) => name === names[at]);
	assert.deepEqual(await eventually(() => listed(w), same), names, message);
}

/** Clicks the entry named `name` once it is drawn. */
async function enter(w: World, name: string): Promise<void> {
	const selector = `[data-files-entry=${JSON.stringify(name)}]`;
	await w.page.browser.wait(`document.querySelector(${JSON.stringify(selector)}) !== null`);
	await w.page.browser.click(selector);
}

describe("the pickers", { skip: BROWSER_SKIP }, () => {
	let root = "";
	beforeEach(async () => {
		// Resolved: the server answers paths through links (macOS's temp folder is one).
		root = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-picker-")));
		await mkdir(join(root, "webshop", "src"), { recursive: true });
		await writeFile(join(root, "webshop", "package.json"), "{}");
		await writeFile(join(root, "notes.txt"), "notes");
		await symlink(join(root, "notes.txt"), join(root, "link-to-notes"));
		await symlink(join(root, "webshop"), join(root, "link-to-webshop"));
	});
	afterEach(async () => {
		await rm(root, { recursive: true, force: true });
	});

	// The phone's run: the picker's sheet and its Use visible on a phone (the desktop's and every other rule of the
	// pickers are `picker-stand-ins.test.tsx`'s, ERNDL-1768).
	for (const viewport of [PHONE]) {
		const form = "phone";
		it(`the folder picker lists only folders and picks the folder shown (${form})`, async () => {
			const w = await pickerWorld(viewport);
			try {
				await w.open("folder", { start: root });
				await w.at(root);
				await lists(w, ["webshop"], "no file in the folder picker");
				await enter(w, "webshop");
				await w.at(join(root, "webshop"));
				await lists(w, ["src"]);
				await w.page.browser.screenshot(join(SHOTS, `files-folder-picker-${form}.png`));
				const use = "[data-files-use]";
				assert.ok(
					await w.page.browser.evaluate<boolean>(
						`document.querySelector(${JSON.stringify(use)}).checkVisibility({ visibilityProperty: true, opacityProperty: true })`,
					),
				);
				await w.page.browser.click(use);
				assert.equal(await w.picked(), join(root, "webshop"), "the folder shown is picked");
				await w.page.browser.wait(`document.querySelector("[data-files-picker]") === null`);
				assert.deepEqual(w.page.browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}

	it("a person without Use on the machine is refused in the picker", async () => {
		const w = await pickerWorld(DESKTOP, "noUse");
		try {
			await w.open("folder", { start: root, workspace: w.team });
			await w.page.browser.wait(`document.querySelector("[data-files-denied]") !== null`);
			assert.ok(
				await w.page.browser.evaluate<boolean>(`document.querySelector("[data-files-rows]") === null`),
				"a person without Use sees no folder",
			);
		} finally {
			await w.close();
		}
	});
});
