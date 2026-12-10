// The folder and file pickers (`picker.tsx`, ERNDL-1438) in a browser on a real server, through the picker probe (a
// form's caller of the `FolderPicker` and `FilePicker` tokens): the folder picker lists only folders, a page at a time
// (More), and reads no page past them; it picks the folder shown; the file picker lists folders and files and picks a file by
// a tap; the path line (crumbs) goes to any folder above; without a start the picker opens at the machine's home (the
// server's `home`, the folder a session with none starts in); a start
// is resolved first (a link, a trailing `/`), so the folder picked is; an answer that comes after the picker closed is
// dropped; a person without Use on the machine there is refused in the picker; a folder that can't be listed says why,
// Retry listing it again; a filter narrows the folders loaded. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until, type WorkspaceId } from "@earendil-works/p4/v1";
import { type MachineId, MachineV1, ThisDevice } from "@earendil-works/p4/v1/environments";
import { OneThing } from "@earendil-works/p4/v1/server";
import {
	BROWSER_SKIP,
	DESKTOP,
	ids,
	type OpenedPage,
	openPage,
	PHONE,
	SHOTS,
	type Viewport,
} from "@earendil-works/p4/v1/testing";
import { ThingsStore } from "../../../src/things/contract.server.ts";
import { NO_PARENT } from "../../../src/things/tables.ts";
import { Place } from "../../../test/plugins/places/contract.ts";
import { eventually, within } from "../../../test/until.ts";
import { gatedFrames, gateFrames, recordFrames, releaseFrames } from "../../things/test/page-world.ts";
import { FILES_PAGE as PAGE } from "../contract.ts";

/** The picker probe (paths from `apps/p4`). */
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
			plugins: ["test/plugins/places", PROBE],
			viewport,
			as: (server, ctx) =>
				server.host.root(async (rctx) => {
					const store = await rctx.get(ThingsStore, {});
					pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, ctx)).items[0]!.workspace;
					team = await store.makeWorkspace(
						{ kind: Place.name, workspace: pi, name: "Team", input: {}, by: BY },
						ctx,
					);
					const owner = (await store.machineOwner({}, ctx)).person;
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
		root = await realpath(await mkdtemp(join(tmpdir(), "p4-picker-")));
		await mkdir(join(root, "webshop", "src"), { recursive: true });
		await writeFile(join(root, "webshop", "package.json"), "{}");
		await writeFile(join(root, "notes.txt"), "notes");
		await symlink(join(root, "notes.txt"), join(root, "link-to-notes"));
		await symlink(join(root, "webshop"), join(root, "link-to-webshop"));
	});
	afterEach(async () => {
		await rm(root, { recursive: true, force: true });
	});

	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";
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

	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";
		it(`a folder that can't be listed says why, and Retry lists it once it can be (${form})`, async () => {
			const locked = join(root, "locked");
			await mkdir(locked);
			await chmod(locked, 0o000);
			const w = await pickerWorld(viewport);
			try {
				await w.open("folder", { start: root });
				await w.at(root);
				await enter(w, "locked");
				await w.page.browser.wait(`document.querySelector("[data-files-failed] [role=alert]") !== null`);
				await w.page.browser.screenshot(join(SHOTS, `files-folder-picker-failed-${form}.png`));
				await chmod(locked, 0o755);
				await w.page.browser.click("[data-files-retry]");
				await w.at(locked);
				await lists(w, [], "listed once it can be read");
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await chmod(locked, 0o755);
				await w.close();
			}
		});
	}

	it("the folder picker filters the folders loaded by words", async () => {
		await mkdir(join(root, "website"));
		const w = await pickerWorld(DESKTOP);
		try {
			await w.open("folder", { start: root });
			await w.at(root);
			await lists(w, ["webshop", "website"]);
			await w.page.browser.type("[data-files-filter]", "websi");
			await w.page.browser.wait(`document.querySelectorAll("[data-files-entry]").length === 1`);
			await lists(w, ["website"]);
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("the folder picker reads the folders a page at a time", async () => {
		// One page and one more of folders: More shows the rest.
		const many = join(root, "many");
		const names = Array.from({ length: PAGE + 1 }, (_, at) => `d${String(at).padStart(3, "0")}`);
		for (const name of names) await mkdir(join(many, name), { recursive: true });
		const w = await pickerWorld(DESKTOP);
		try {
			await w.open("folder", { start: many });
			await w.at(many);
			await lists(w, names.slice(0, PAGE), "the first page");
			await w.page.browser.click("[data-files-more]");
			await w.page.browser.wait(`document.querySelectorAll("[data-files-entry]").length === ${PAGE + 1}`);
			await lists(w, names, "the folders past the first page");
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("the folder picker reads no page past the folders", async () => {
		// A first page ending among the files, with more files after it: the folders ended, so no More.
		const mixed = join(root, "mixed");
		const folders = Array.from({ length: PAGE / 2 }, (_, at) => `d${String(at).padStart(3, "0")}`);
		for (const name of folders) await mkdir(join(mixed, name), { recursive: true });
		for (let at = 0; at < PAGE; at++) await writeFile(join(mixed, `f${String(at).padStart(3, "0")}.txt`), "");
		const w = await pickerWorld(DESKTOP);
		try {
			await w.open("folder", { start: mixed });
			await w.at(mixed);
			await lists(w, folders);
			assert.ok(
				await w.page.browser.evaluate<boolean>(`document.querySelector("[data-files-more]") === null`),
				"no More once the folders ended",
			);
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});

	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";
		it(`the file picker lists folders and files and picks a file by a tap (${form})`, async () => {
			const w = await pickerWorld(viewport);
			try {
				await w.open("file", { start: root });
				await w.at(root);
				await lists(
					w,
					["webshop", "link-to-notes", "link-to-webshop", "notes.txt"],
					"folders first, then files and links",
				);
				await w.page.browser.screenshot(join(SHOTS, `files-file-picker-${form}.png`));
				await enter(w, "webshop");
				await w.at(join(root, "webshop"));
				await enter(w, "package.json");
				assert.equal(
					await w.picked(),
					join(root, "webshop", "package.json"),
					"the file picker picks a file by a tap",
				);
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});
	}

	it("a start is resolved first, so the folder picked is", async () => {
		const w = await pickerWorld(DESKTOP);
		try {
			await w.open("folder", { start: `${join(root, "link-to-webshop")}/` });
			await w.page.browser.wait(`document.querySelector("[data-files-rows]") !== null`);
			assert.equal(
				await w.page.browser.evaluate<string>(
					`document.querySelector("[data-files-picker]").dataset.filesPickerAt`,
				),
				join(root, "webshop"),
				"the folder shown is resolved",
			);
			await w.page.browser.click("[data-files-use]");
			assert.equal(await w.picked(), join(root, "webshop"), "the folder picked is resolved");
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("a link's answer that comes after the picker closed picks nothing", async () => {
		const w = await pickerWorld(DESKTOP);
		try {
			const { browser } = w.page;
			await w.open("file", { start: root });
			await w.at(root);
			// The link's `info` held back until the picker is closed.
			await gateFrames(w.page, "link-to-notes");
			await enter(w, "link-to-notes");
			await gatedFrames(w.page);
			await browser.click("[data-sheet-close]");
			await browser.wait(`document.querySelector("[data-files-picker]") === null`);
			await releaseFrames(w.page);
			// A listing asked after it is answered after it: once it shows (or, wrongly, the late answer picked), the
			// late answer has come.
			await w.ask("file", { start: root });
			await browser.wait(
				`document.documentElement.dataset.pickerProbePicked !== undefined || document.querySelector('[data-files-picker-at=${JSON.stringify(root)}] [data-files-rows]') !== null`,
			);
			assert.equal(await w.picked(), null, "a late answer picks nothing");
			assert.deepEqual(browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("the path line goes to the folders above", async () => {
		const w = await pickerWorld(DESKTOP);
		try {
			await w.open("folder", { start: join(root, "webshop", "src") });
			await w.at(join(root, "webshop", "src"));
			await w.page.browser.click(`[data-files-crumb=${JSON.stringify(join(root, "webshop"))}]`);
			await w.at(join(root, "webshop"));
			await w.page.browser.click(`[data-files-crumb=${JSON.stringify(root)}]`);
			await w.at(root);
			await lists(w, ["webshop"]);
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("without a start the picker opens at the machine's home", async () => {
		const w = await pickerWorld(DESKTOP);
		try {
			await w.open("folder");
			await w.at(await realpath(w.page.server.home));
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});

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
