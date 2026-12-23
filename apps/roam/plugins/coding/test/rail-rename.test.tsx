// A rename in place in the rail (`rail-row-view.tsx`, `rail-menu.tsx`) in the coding app on its server (`codingPage`): by
// double click or keyboard, before the permission is in, refused it, or with the focus moved on; beside a rename by someone
// else; the keys of an input method; a refused write corrected; a thing's; and a touch or a modified click left to the
// link. From a row's menu at both widths: `rail-view.component.test.tsx`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type ThingId, Workspace } from "@earendil-works/pi-roam/v1";
import { DESKTOP, ids, PHONE } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { CodingToolsKind } from "@earendil-works/pi-roam/v1/tools";
import { fireEvent, waitFor } from "@testing-library/dom";
import { at, codingPage } from "../../../test/coding-page.tsx";
import testApp from "../../../test/plugins/test-app/web.tsx";
import { absent, gone, here, present } from "../../../test/world-page.tsx";
import { openRail } from "./rail-page.tsx";

const FIELD = "[data-coding-rename]";
const lineOf = (workspace: string) => `[data-coding-row='${workspace}']`;

/** Every rename the page asked for. */
const writes = (page: ComponentPage) =>
	page.calls.log.filter(({ method }) => method === "setName" || method === "renameThing");

/** The coding app at Pi. */
const atPi = () => codingPage({}, ({ pi }) => ({ address: at([pi]) }));

describe("a double click on a row", () => {
	for (const outcome of ["granted", "refused", "left"] as const)
		it(`opens the session at once but waits for its own Rename (${outcome})`, async () => {
			const { page, loose, p3 } = await codingPage({ as: "outsider" }, async ({ pi, loose, role }) => {
				await role(pi, "editor");
				if (outcome === "refused") await role(loose, "viewer");
				return { address: at([pi]) };
			});
			const session = lineOf(loose);
			const link = await present(session);
			const other = await present(lineOf(p3));
			await page.loaded();
			const { frames } = page;
			const before = page.moves.length;
			frames.gate(loose);
			await page.user.dblClick(link);
			await present(`${session}[aria-busy='true']`);
			assert.ok(absent(FIELD), "no field before permission");
			assert.equal(page.moves[before]?.kind, "push");
			if (outcome === "left") other.focus();
			frames.release();
			await present(`[data-coding-session='${loose}']`);
			await present(`${session}:not([aria-busy])`);
			await page.loaded();
			assert.deepEqual(
				page.moves.slice(before).map(({ kind }) => kind),
				["push", "replace"],
			);
			if (outcome === "granted") {
				const input = await present(FIELD);
				assert.ok(input instanceof HTMLInputElement && document.activeElement === input);
				assert.equal(input.value.slice(input.selectionStart!, input.selectionEnd!), "Loose ends");
				await page.user.keyboard("Not saved{Escape}");
				assert.ok(document.activeElement === link, "Escape returns to the row");
			} else {
				assert.ok(absent(FIELD));
				if (outcome === "left") assert.ok(document.activeElement === other);
			}
			assert.deepEqual(writes(page), []);
		});

	for (const viewport of [DESKTOP, PHONE])
		it(`by touch, or with a modifier, is the link's (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const { page, p3 } = await codingPage({ viewport }, ({ pi }) => ({ address: at([pi]) }));
			await openRail(page, viewport);
			const link = await present(lineOf(p3));
			await page.loaded();
			// Observe clicks after React, before the document follows the link or the browser opens another tab.
			const prevented: boolean[] = [];
			document.body.addEventListener("click", (event) => {
				prevented.push(event.defaultPrevented);
				event.preventDefault();
			});
			for (const pointerType of ["touch", "mouse"])
				for (const detail of [1, 2]) {
					fireEvent.pointerDown(link, { pointerType });
					fireEvent.click(link, { detail, ctrlKey: pointerType === "mouse" && !viewport.phone });
				}
			await page.loaded();
			assert.deepEqual(prevented, [false, false, false, false]);
			assert.ok(absent(FIELD));
		});
});

describe("a name edited in its row", () => {
	it("from the keyboard's menu, at a place opening in another app, moves nowhere; an input method's keys leave the field alone", async () => {
		const { page, pi, p3 } = await codingPage(
			{ facets: [{ name: "test-app", facet: testApp }] },
			async ({ pi, p3, things }) => {
				const app = ids.view("roam-test-app.global");
				await things.setOpensWith({ workspace: p3, opensWith: { kind: "app", app } });
				return { address: at([pi]) };
			},
		);
		await present(`${lineOf(p3)} [data-coding-opens-in]`);
		const link = await present(lineOf(p3));
		link.focus();
		await page.user.keyboard("{ContextMenu}");
		const rename = await present("[data-coding-menu] [data-coding-action='pi.coding.rename']");
		rename.focus();
		await page.user.keyboard("{Enter}");
		const input = await present(`[data-coding-item='${p3}'] ${FIELD}:focus`);
		await page.user.keyboard("New name");
		for (const key of ["Enter", "Escape"]) {
			assert.ok(fireEvent.keyDown(input, { key, isComposing: true }));
			assert.ok(fireEvent.keyDown(input, { key, keyCode: 229 }));
		}
		assert.ok(fireEvent.keyDown(input, { key: "F10", code: "F10", shiftKey: true }), "native keyboard menu");
		assert.ok(fireEvent.contextMenu(input), "native text menu");
		const shortcuts: string[] = [];
		const pressed = (event: KeyboardEvent) => {
			if (event.ctrlKey && !event.defaultPrevented) shortcuts.push(event.key);
		};
		document.body.addEventListener("keydown", pressed);
		fireEvent.keyDown(input, { key: "b", ctrlKey: true });
		document.body.removeEventListener("keydown", pressed);
		assert.deepEqual(shortcuts, ["b"], "global shortcuts still bubble");
		assert.ok(document.activeElement === input);
		await page.user.keyboard("{Escape}");
		assert.ok(document.activeElement === link);
		assert.equal(here(), at([pi]));
		assert.deepEqual(writes(page), []);
	});

	it("untouched, is no write after someone else's rename; nor is a blank or the same name", async () => {
		const { page, p3 } = await atPi();
		const link = await present(lineOf(p3));
		await page.loaded();
		await page.user.dblClick(link);
		await present(FIELD);
		await page.things.renameWorkspace({ workspace: p3, name: "Changed elsewhere" });
		await waitFor(() => assert.equal(link.textContent, "Changed elsewhere"));
		await page.user.keyboard("{Enter}");
		// The very name someone else gives it meanwhile is no write either.
		await page.user.dblClick(link);
		await present(FIELD);
		await page.things.renameWorkspace({ workspace: p3, name: "Agreed" });
		await waitFor(() => assert.equal(link.textContent, "Agreed"));
		await page.user.keyboard("Agreed{Enter}");
		assert.ok(document.activeElement === link);
		await page.things.renameWorkspace({ workspace: p3, name: "Changed elsewhere" });
		await waitFor(() => assert.equal(link.textContent, "Changed elsewhere"));
		for (const value of ["   ", " Changed elsewhere "]) {
			await page.user.dblClick(link);
			await present(FIELD);
			await page.user.keyboard(`${value}{Enter}`);
			assert.ok(document.activeElement === link);
		}
		await page.loaded();
		assert.deepEqual(writes(page), []);
	});

	it("is written once by Enter and the blur after it, leaves the focus elsewhere, and refused stays with its error to correct", async () => {
		const { page, p3, loose } = await atPi();
		const link = await present(lineOf(p3));
		const other = await present(lineOf(loose));
		await page.loaded();
		await page.user.dblClick(link);
		const input = await present(FIELD);
		assert.ok(input instanceof HTMLInputElement);
		const held = page.calls.hold(Workspace, "setName");
		await page.user.keyboard("  Proposed  {Enter}{Enter}");
		await held.made;
		await waitFor(() => assert.ok(input.readOnly));
		other.focus();
		assert.equal(writes(page).length, 1, "one write");
		held.refuse(new Error("Name refused"));
		const alert = await present(`[data-coding-item='${p3}'] [role=alert]`);
		assert.ok(document.activeElement === other);
		assert.equal(input.value, "  Proposed  ");
		assert.equal(input.getAttribute("aria-invalid"), "true");
		assert.ok(document.getElementById(input.getAttribute("aria-describedby")!)?.contains(alert));
		assert.equal(alert.textContent, "That didn't work: Name refused");
		await page.user.clear(input);
		await page.user.keyboard("  Corrected  ");
		other.focus();
		await waitFor(() => assert.ok(!input.isConnected));
		assert.ok(document.activeElement === other);
		await waitFor(() => assert.equal(document.querySelector(lineOf(p3))?.textContent, "Corrected"));
		assert.deepEqual(
			writes(page).map(({ args }) => args),
			[[{ name: "Proposed" }], [{ name: "Corrected" }]],
		);
	});

	it("of a thing is its place's renameThing; an answer that comes late takes no focus back", async () => {
		const { page, pi, p3, loose } = await atPi();
		const thing = (await page.things.placesIn(pi)).find(({ kind }) => kind === CodingToolsKind.name)!
			.thing as ThingId;
		await present("[data-coding-things-switch]");
		// The foot is as wide as what is in it: the Inbox\'s count moves the switch.
		await page.loaded();
		await page.user.click(await present("[data-coding-things-switch='content']"));
		const row = await present(`[data-coding-level='${pi}'] [data-coding-thing='${thing}']`);
		await present(lineOf(p3));
		await page.loaded();
		await page.user.dblClick(row);
		const input = await present(FIELD);
		const held = page.calls.hold(Workspace, "renameThing");
		await page.user.keyboard("New tools{Enter}");
		await held.made;
		const other = await present(lineOf(loose));
		other.focus();
		held.release();
		await gone(FIELD);
		assert.ok(!input.isConnected);
		await page.loaded();
		assert.ok(document.activeElement === other, "the focus stays where the person put it");
		assert.deepEqual(
			writes(page).map(({ params, args }) => ({ params, args })),
			[{ params: { workspace: pi }, args: [{ thing, name: "New tools" }] }],
		);
		await waitFor(() =>
			assert.equal(document.querySelector(`[data-coding-thing='${thing}']`)?.textContent, "New tools"),
		);
	});
});
