// The rail's Pinned section (`rail-sections.tsx`, `pins.ts`) in the coding app on its server (`codingPage`), the pins the
// person's marks and the list the server's Selection of them: Pin moves a session to the section on top, out of its level,
// Unpin moves it back, the focus with it, to its row or the nearest visible place, opening no folded level; without pins
// the section draws nothing; a place whose sessions all show there says how many; More's rows stay across navigation; a
// pinned session opened unfolds nothing; Unpin needs no answer from Locate, failed or on its way; a failed list or failed
// marks say so without hiding a session or the menu's other items; no Pin where the reader may not list the root. A
// redesigned rail's: `rail-view.component.test.tsx`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Locate, MyMarks, SelectionList, type SessionId } from "@earendil-works/pi-roam/v1";
import { PHONE, Place } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { at, type CodingTree, codingPage } from "../../../test/coding-page.tsx";
import { absent, gone, present } from "../../../test/world-page.tsx";
import { Pinned, PinnedSessions } from "../pins.ts";
import { itemsAt, openRail } from "./rail-page.tsx";

/** The person's pin on `session`, made before the page opens. */
const pinned = ({ things, person }: CodingTree, session: SessionId) =>
	things.setMark({ person, workspace: session, row: session, mark: Pinned.name, value: true });

/** Every mark the page wrote, in order. */
const markWrites = (page: ComponentPage) =>
	page.calls.log.flatMap(({ contract, method, args }) => (contract === MyMarks.name && method === "set" ? args : []));

const PINNED = "[data-coding-sidebar] [data-coding-pinned]";
const inPinned = (session: SessionId) => `[data-coding-pinned-item='${session}']`;
const action = (name: "pin" | "unpin" | "rename") => `[data-coding-menu] [data-coding-action='pi.coding.${name}']`;
const focused = () => document.activeElement?.getAttribute("data-coding-row") ?? document.activeElement?.tagName;

describe("the rail's Pinned section", () => {
	it("moves one row and its focus between its level and Pinned", async () => {
		const { page, pi, p3, loose } = await codingPage({}, ({ pi, loose }) => ({ address: at([pi, loose]) }));
		const item = `${PINNED} ${inPinned(loose)}`;
		const mark = { workspace: loose, row: loose, mark: Pinned.name };
		const pick = async (row: string, name: "pin" | "unpin") => {
			await page.user.click(await present(`${row} [data-coding-more]`));
			await present(action(name));
			const first = await present("[data-coding-menu] [data-coding-action]");
			assert.equal(first.dataset.codingAction, `pi.coding.${name}`, `${name} first in the menu`);
			await page.user.click(first);
			await gone("[data-coding-menu]");
		};
		await present(`[data-coding-places] [data-coding-item='${loose}']`);
		await page.loaded();
		assert.ok(absent(PINNED), "nothing drawn without pins");
		await pick(`[data-coding-places] [data-coding-item='${loose}']`, "pin");
		await present(item);
		assert.deepEqual(markWrites(page), [{ ...mark, value: true }]);
		assert.equal(document.querySelector(`${PINNED} [data-coding-pinned-label]`)?.textContent, "Pinned");
		const first = document.querySelector("[data-coding-sidebar] :is([data-coding-pinned], [data-coding-places])");
		assert.ok(first?.matches("[data-coding-pinned]"), "Pinned on top, above the tree");
		await waitFor(() => assert.deepEqual(itemsAt(pi), [p3], "a pinned session isn't repeated in its level"));
		assert.equal(
			document.querySelectorAll(`[data-coding-sidebar] [data-coding-row='${loose}'][data-active]`).length,
			1,
			"the shown session selected in its one row",
		);
		await waitFor(() =>
			assert.ok(document.activeElement?.matches(`${item} [data-coding-row]`), "Pin focuses the moved row"),
		);
		await pick(item, "unpin");
		await waitFor(() => assert.deepEqual(itemsAt(pi), [loose, p3], "unpinned: back in its level"));
		assert.deepEqual(markWrites(page), [
			{ ...mark, value: true },
			{ ...mark, value: false },
		]);
		await waitFor(() =>
			assert.ok(
				document.activeElement?.matches(`[data-coding-places] [data-coding-row='${loose}']`),
				"Unpin focuses the row in its level",
			),
		);
		await gone(PINNED);
	});

	it("shows the failed list under Pinned and leaves every session in its level", async () => {
		const { pi, p3, loose, deployFix } = await codingPage({}, async (tree) => {
			await pinned(tree, tree.loose);
			await pinned(tree, tree.deployFix);
			return { address: at([tree.pi, tree.p3, tree.deployFix]), refused: [[SelectionList, "Pinned list down."]] };
		});
		const error = await present("[data-coding-pinned] [data-error-line]");
		assert.match(error.textContent, /Pinned list down\./, "the failed list says why");
		assert.equal((await present("[data-coding-pinned-label]")).textContent, "Pinned");
		await present(`[data-coding-item='${deployFix}']`);
		assert.deepEqual(itemsAt(pi), [loose, p3], "the root keeps its sessions");
		assert.deepEqual(itemsAt(p3), [deployFix], "the project keeps its sessions");
	});

	it("shows failed marks in the menu without losing its other actions", async () => {
		const { page, loose } = await codingPage({}, ({ pi }) => ({
			address: at([pi]),
			refused: [[MyMarks, "Marks down."]],
		}));
		await page.user.click(await present(`[data-coding-item='${loose}'] [data-coding-more]`));
		const error = await present("[data-coding-menu] [data-error-line]");
		assert.match(error.textContent, /Marks down\./, "failed marks say why in the menu");
		await present(action("rename"));
		await page.loaded();
		assert.ok(absent(action("pin")), "no Pin without marks");
	});

	it("offers Unpin even when Locate fails, and focuses the known parent", async () => {
		const { page, p3, deployFix } = await codingPage({}, async (tree) => {
			await pinned(tree, tree.deployFix);
			return { address: at([tree.pi]) };
		});
		await present(`[data-coding-row='${p3}']`);
		await present(inPinned(deployFix));
		await page.loaded();
		page.calls.refuseHolds(Locate, "Locate down.");
		await page.user.click(await present("[data-coding-pinned] [data-coding-more]"));
		const first = await present("[data-coding-menu] :is([data-coding-action='pi.coding.unpin'], [data-error-line])");
		assert.equal(first.dataset.codingAction, "pi.coding.unpin", "Locate failure does not replace Unpin");
		await page.user.click(first);
		await gone(inPinned(deployFix));
		await waitFor(() => assert.equal(focused(), p3, "focus the nearest visible place"));
	});

	it("runs Unpin while Locate is still pending", async () => {
		const { page, loose } = await codingPage({}, async (tree) => {
			await pinned(tree, tree.loose);
			return { address: at([tree.pi]) };
		});
		const more = await present("[data-coding-pinned] [data-coding-more]");
		await page.loaded();
		const { frames } = page;
		frames.gate(Locate.name);
		await page.user.click(more);
		await waitFor(() => assert.ok(frames.held().some((f) => f.kind === "hold" && f.contract === Locate.name)));
		await present(action("rename"));
		const unpin = await present(action("unpin"));
		// The gate holds every later frame too. The call must be queued before we let Locate answer.
		const before = frames.held().length;
		await page.user.click(unpin);
		await waitFor(() => assert.ok(frames.held().some((f, i) => i >= before && f.kind === "call")));
		frames.release();
		await gone("[data-coding-menu]");
		await gone(inPinned(loose));
		assert.deepEqual(markWrites(page), [{ workspace: loose, row: loose, mark: Pinned.name, value: false }]);
	});

	it("offers neither Pin nor Unpin, on a marked or an unmarked session, once the root refuses the list", async () => {
		const { page, pi, loose, marked, role } = await codingPage({ as: "outsider" }, async (tree) => {
			const { pi, loose, role, session } = tree;
			const marked = await session("Marked");
			await role(pi, "editor");
			await role(loose, "editor");
			await role(marked, "editor");
			await pinned(tree, marked);
			return { address: at([pi, loose]), marked, role };
		});
		await present(inPinned(marked));
		await role(pi, "none");
		await gone("[data-coding-pinned]");
		await page.loaded();
		for (const session of [loose, marked]) {
			await page.user.click(await present(`[data-coding-item='${session}'] [data-coding-more]`));
			await present(action("rename"));
			await page.loaded();
			assert.ok(absent(action("pin")), "no Pin at an inert root");
			assert.ok(absent(action("unpin")), "no Unpin at an inert root");
			await page.user.keyboard("{Escape}");
			await gone("[data-coding-menu]");
		}
	});

	it("opens a pinned session without unfolding its project (phone)", async () => {
		const { page, p3, deployFix } = await codingPage({ viewport: PHONE }, async (tree) => {
			await pinned(tree, tree.deployFix);
			return { address: at([tree.pi, tree.loose]) };
		});
		await openRail(page, PHONE);
		const fold = `[data-coding-fold='${p3}']`;
		await present(`${fold}[aria-expanded=false]`);
		await page.user.click(await present(`[data-coding-pinned] [data-coding-row='${deployFix}']`));
		await present(`[data-coding-session='${deployFix}']`);
		await openRail(page, PHONE);
		await page.loaded();
		assert.equal((await present(fold)).getAttribute("aria-expanded"), "false", "Pinned opens no level of its path");
		await page.user.click(await present("[data-coding-pinned] [data-coding-more]"));
		await present("[data-coding-menu-sheet] [data-coding-action='pi.coding.unpin']");
	});

	for (const nested of [false, true])
		it(`Unpin focuses the folded ${nested ? "ancestor" : "parent"} without opening it`, async () => {
			const { page, p3, pin } = await codingPage({}, async (tree) => {
				const { pi, p3, loose, deployFix, place, session } = tree;
				const pin = nested ? await session("Deep", await place("Folder", p3, Place)) : deployFix;
				await pinned(tree, pin);
				return { address: at([pi, loose]), pin };
			});
			if (!nested) {
				await page.user.click(await present(`[data-coding-pinned] [data-coding-row='${pin}']`));
				await present(`[data-coding-session='${pin}']`);
			}
			await page.user.click(await present("[data-coding-pinned] [data-coding-more]"));
			await page.user.click(await present(action("unpin")));
			await gone(inPinned(pin));
			await waitFor(() => assert.equal(focused(), p3, "focus the nearest visible place"));
			await page.loaded();
			assert.equal(document.querySelector(`[data-coding-fold='${p3}']`)?.getAttribute("aria-expanded"), "false");
		});

	it("keeps a pin in its level until More draws it, then in Pinned across navigation", async () => {
		const { page, pi, p3, loose } = await codingPage({}, async (tree) => {
			const { pi, p3, loose, session } = tree;
			// The list is the newest first: the one made first is the last of 51, past its first 50.
			await pinned(tree, loose);
			for (let n = 0; n < 50; n++) await pinned(tree, await session(`Pin ${n}`, p3));
			return { address: at([pi]) };
		});
		const more = await present("[data-coding-pinned] button:not([data-coding-more])");
		await present(`[data-coding-places] [data-coding-item='${loose}']`);
		await page.loaded();
		assert.deepEqual(itemsAt(pi), [loose, p3], "an unlisted pin stays in its level");
		await page.user.click(more);
		await present(inPinned(loose));
		await waitFor(() => assert.deepEqual(itemsAt(pi), [p3], "only a listed pin leaves its level"));
		const lists = () =>
			page.frames
				.holds()
				.filter(
					({ contract, params }) =>
						contract === SelectionList.name && JSON.parse(params).selection === PinnedSessions.name,
				).length;
		assert.equal(lists(), 1);
		const row = await present("[data-coding-pinned] [data-coding-row]");
		const session = row.dataset.codingRow!;
		await page.user.click(row);
		await present(`[data-coding-session='${session}']`);
		await page.loaded();
		assert.ok(!absent(inPinned(loose)), "More's row stays in Pinned");
		assert.deepEqual(itemsAt(pi), [p3], "the extra pin stays out of its level");
		assert.equal(lists(), 1, "navigation opens no new Pinned list");
	});
});

describe("a place whose sessions all show in Pinned", () => {
	it("says how many show there, in its empty note's place; unpinned, its session is back", async () => {
		const { page, p3, deployFix } = await codingPage({}, ({ pi, p3 }) => ({ address: at([pi, p3]) }));
		const level = `[data-coding-sidebar] [data-coding-level='${p3}']`;
		await page.user.click(await present(`${level} [data-coding-item='${deployFix}'] [data-coding-more]`));
		await page.user.click(await present(action("pin")));
		await present(inPinned(deployFix));
		await gone(`${level} [data-coding-item]`);
		await waitFor(() =>
			assert.equal(
				document.querySelector(`${level} [data-coding-pinned-note]`)?.textContent,
				"1 session in Pinned",
				"a level whose sessions all show in Pinned says so",
			),
		);
		assert.ok(absent(`${level} [data-coding-empty-note]`), "not Nothing here yet");
		await page.user.click(await present(`${inPinned(deployFix)} [data-coding-more]`));
		await page.user.click(await present(action("unpin")));
		await present(`${level} [data-coding-item='${deployFix}']`);
		assert.ok(absent(`${level} [data-coding-pinned-note]`), "back: no note");
	});
});
