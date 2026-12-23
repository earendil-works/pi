// The rail's folds (`rail-folds.ts`) in the coding app on its server (`codingPage`), across a page load (one case says what the
// storage holds, the next starts from that): a level the person opened or folded comes back as they left it, a level only
// the address's path opened does not; the root's Archive and a group of things come back open.
// roam-test: plugins src/api/v1/testing/faux-model-provider

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PersonId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { waitFor } from "@testing-library/dom";
import { at, type CodingTree, codingPage } from "../../../test/coding-page.tsx";
import { modelProvider } from "../../../test/component-world.node.ts";
import { storageNow } from "../../../test/stored-slots.tsx";
import { absent, present } from "../../../test/world-page.tsx";

/** Whether the fold `selector` finds says it is expanded. */
const expanded = (selector: string) => document.querySelector(selector)?.getAttribute("aria-expanded");

/** Level `id`'s fold. */
const levelFold = (id: string) => `[data-coding-fold='${id}']`;

/** The records of `person`'s slot `slot` of the rail in the storage: each fold's key, and whether it is open. */
function recordsOf(person: PersonId, slot: string): Readonly<Record<string, unknown>> {
	const prefix = `pi.page-slot:${person}:pi.coding.${slot}:`;
	return Object.fromEntries(
		Object.entries(storageNow())
			.filter(([key]) => key.startsWith(prefix))
			.map(([key, record]) => [key.slice(prefix.length), JSON.parse(record).value]),
	);
}

/** Puts `person`'s record of the fold `key` in the storage, as a page before this one left it. */
function stored(person: PersonId, slot: string, key: string, open: boolean): void {
	const record = { version: 1, lastUse: 1, value: open };
	localStorage.setItem(`pi.page-slot:${person}:pi.coding.${slot}:${key}`, JSON.stringify(record));
}

/** The coding app at the path `path` answers, the storage as `path` left it. */
const opened = (path: (tree: CodingTree) => readonly WorkspaceId[]) =>
	codingPage({}, (tree) => ({ address: at(path(tree)), person: tree.person }));

describe("the rail's levels across a page load", () => {
	it("store nothing of a level the path opened, and one the person opened as open", async () => {
		const { page, pi, p3, loose, person } = await opened(({ pi, p3, deployFix }) => [pi, p3, deployFix]);
		await waitFor(() => assert.equal(expanded(levelFold(p3)), "true"));
		await page.user.click(await present(`[data-coding-row='${loose}']`));
		await present(`[data-coding-session='${loose}']`);
		await page.loaded();
		assert.deepEqual(recordsOf(person, "rail-level"), {}, "a level the path opened is not stored");
		await page.user.click(await present(levelFold(p3)));
		await waitFor(() => assert.deepEqual(recordsOf(person, "rail-level"), { [`${pi}:${p3}`]: false }));
		await page.user.click(await present(levelFold(p3)));
		await waitFor(() => assert.deepEqual(recordsOf(person, "rail-level"), { [`${pi}:${p3}`]: true }));
	});

	it("open one the person opened, not one nothing is stored of", async () => {
		const { p3, deployFix } = await opened(({ pi, p3, loose, person }) => {
			stored(person, "rail-level", `${pi}:${p3}`, true);
			return [pi, loose];
		});
		await waitFor(() => assert.equal(expanded(levelFold(p3)), "true"));
		await present(`[data-coding-row='${deployFix}']`);
	});

	it("leave folded one nothing is stored of, off the path", async () => {
		const { page, p3, loose } = await opened(({ pi, loose }) => [pi, loose]);
		await present(`[data-coding-session='${loose}']`);
		await present(levelFold(p3));
		await page.loaded();
		assert.equal(expanded(levelFold(p3)), "false");
	});

	it("keep one the person folded folded, also where the path reaches it", async () => {
		const { page, p3, deployFix } = await opened(({ pi, p3, deployFix, person }) => {
			stored(person, "rail-level", `${pi}:${p3}`, false);
			return [pi, p3, deployFix];
		});
		await present(`[data-coding-session='${deployFix}']`);
		await present(levelFold(p3));
		await page.loaded();
		assert.equal(expanded(levelFold(p3)), "false");
		assert.ok(absent(`[data-coding-row='${deployFix}']`), "p3's rows folded away");
	});
});

describe("the rail's other folds across a page load", () => {
	const group = "[data-coding-things-group]";
	/** The storage's keys of the root's Archive and of Pi's group of model providers. */
	const keys = (pi: WorkspaceId) => [`${pi}:archive`, `${pi}:${pi}:group:here:pi.test-model-provider.faux`] as const;
	/** Two things of one kind in Pi: a group of its own in the rail. */
	const twoProviders = async ({ pi, person }: CodingTree) => {
		for (const name of ["one", "two"]) await modelProvider(pi, person, name);
	};

	it("store the root's Archive and a group of things the person opened", async () => {
		const { page, person, pi } = await codingPage({}, async (tree) => {
			await twoProviders(tree);
			return { address: at([tree.pi]), person: tree.person };
		});
		await present("[data-coding-things-switch]");
		// The foot is as wide as what is in it: the Inbox\'s count moves the switch.
		await page.loaded();
		await page.user.click(await present("[data-coding-rail-foot] [data-coding-things-switch]"));
		await page.user.click(await present(group));
		await waitFor(() => assert.equal(expanded(group), "true"));
		await page.user.click(await present("[data-coding-archive-fold]"));
		await present("[data-coding-archive='open']");
		const [archive, providers] = keys(pi);
		await waitFor(() => assert.deepEqual(recordsOf(person, "rail-fold"), { [archive]: true, [providers]: true }));
	});

	it("open both again", async () => {
		const { page } = await codingPage({}, async (tree) => {
			await twoProviders(tree);
			for (const key of keys(tree.pi)) stored(tree.person, "rail-fold", key, true);
			return { address: at([tree.pi]) };
		});
		await present("[data-coding-archive='open']");
		await present("[data-coding-things-switch]");
		// The foot is as wide as what is in it: the Inbox\'s count moves the switch.
		await page.loaded();
		await page.user.click(await present("[data-coding-rail-foot] [data-coding-things-switch]"));
		await waitFor(() => assert.equal(expanded(group), "true"));
	});
});
