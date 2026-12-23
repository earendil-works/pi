// The Terminals list's width (`list-width.ts`) in a page: a stored page slot of the terminals plugin, per
// person on this device, so a width the person set survives a remount (as a plugin reload remounts the pane: from page
// state, its record gone) and a page load (the next case's page starts from the storage this one's holds); a drag moves the border with no write
// and sets the width once, at its end; a full storage throws out of no handler (a key, a drag's end), the width kept
// for the page; the raw key the width had before is ignored.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PersonId } from "@earendil-works/pi-roam/v1";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { useRef } from "react";
import { dragSplitter, Known, remount, storageNow, storedPage, withFullStorage } from "../../../test/stored-slots.tsx";
import { useListWidth } from "../list-width.ts";

/** Anna's record of the width, as the base names it. */
const recordOf = (person: PersonId) => `pi.page-slot:${person}:pi.terminals.list-width:`;

/** The list and its splitter, once the page knows its person; `mount` marks which mount it is. */
function List({ mount }: { readonly mount: number }) {
	return (
		<Known>
			<Shown mount={mount} />
		</Known>
	);
}

/** The list and its splitter: the width as the list shows it (`default` for none). */
function Shown({ mount }: { readonly mount: number }) {
	const list = useRef<HTMLElement>(null);
	const width = useListWidth(list);
	return (
		<>
			<aside data-mount={mount} data-width={width.width ?? "default"} ref={list} style={{ width: 0 }} />
			{/* biome-ignore lint/a11y/useSemanticElements: the splitter as the frame draws it. */}
			<div
				aria-valuenow={width.measured.now}
				data-splitter=""
				onKeyDown={width.onKeyDown}
				onPointerDown={width.onPointerDown}
				role="separator"
				style={{ position: "absolute", left: 300, top: 0, width: 8, height: 200 }}
				tabIndex={0}
			/>
		</>
	);
}

/** The width the list shows. */
const shown = () => document.querySelector<HTMLElement>("[data-width]")?.dataset.width;

/** The splitter, once drawn. */
const splitter = () => document.querySelector<HTMLElement>("[data-splitter]")!;

/** Steps the width one key to the start (from the empty list's 0 px: 16 px). */
async function widen(page: ComponentPage): Promise<void> {
	splitter().focus();
	await page.user.keyboard("{ArrowLeft}");
}

/** A width of 16 px as the page keeps it, last used at `lastUse`. */
const kept = (lastUse: number) => JSON.stringify({ version: 1, lastUse, value: 16 });

describe("the Terminals list's width", () => {
	it("survives a remount from page state, kept in storage per person on this device", async () => {
		const page = await storedPage();
		const record = recordOf(page.person);
		page.render(<List mount={1} />);
		await waitFor(() => assert.equal(shown(), "default"));
		await widen(page);
		await waitFor(() => assert.equal(shown(), "16"));
		await waitFor(() => assert.equal(JSON.parse(localStorage.getItem(record) ?? "null")?.value, 16));
		const { lastUse } = JSON.parse(localStorage.getItem(record)!);
		assert.deepEqual(storageNow(), { [record]: kept(lastUse) }, "what the next page load finds");
		// The record gone: what the remount shows comes from page state.
		localStorage.removeItem(record);
		await remount(page, <List mount={2} />);
		assert.equal(shown(), "16", "a remount finds it");
	});

	it("survives a page load, from the storage the page before left", async () => {
		const page = await storedPage((person) => ({ [recordOf(person)]: kept(Date.now()) }));
		page.render(<List mount={3} />);
		await waitFor(() => assert.ok(document.querySelector("[data-mount='3']") !== null));
		assert.equal(shown(), "16", "a page load reads it back");
	});

	it("moves the border with no write while dragged, and keeps the width at the drag's end", async () => {
		const page = await storedPage();
		const record = recordOf(page.person);
		page.render(<List mount={1} />);
		await waitFor(() => assert.equal(shown(), "default"));
		await dragSplitter(page, splitter(), -50, async () => {
			await waitFor(() => assert.equal(shown(), "50"));
			assert.equal(localStorage.getItem(record), null, "nothing written while it moves");
		});
		await waitFor(() => assert.equal(JSON.parse(localStorage.getItem(record) ?? "null")?.value, 50));
	});

	it("throws out of no handler on a full storage, keeping the width for the page", async () => {
		const page = await storedPage();
		const record = recordOf(page.person);
		const { thrown } = await withFullStorage(async (tried) => {
			page.render(<List mount={1} />);
			await waitFor(() => assert.equal(shown(), "default"));
			await widen(page);
			await waitFor(() => assert.equal(shown(), "16"));
			const before = tried.get(record) ?? 0;
			// The list as laid out is empty, 0 px wide, whatever its width is kept as: a drag starts from there.
			await dragSplitter(page, splitter(), -50, async () => {
				await waitFor(() => assert.equal(shown(), "50"));
				assert.equal(tried.get(record) ?? 0, before, "no write tried while it moves");
			});
			await waitFor(() => assert.equal(tried.get(record), before + 1, "one write tried at the drag's end"));
			assert.equal(shown(), "50");
		});
		assert.equal(thrown.length, 0);
	});

	it("ignores the raw key the width was kept under before", async () => {
		const page = await storedPage(() => ({ "pi.terminals.list-width": "300" }));
		page.render(<List mount={1} />);
		await waitFor(() => assert.ok(document.querySelector("[data-mount='1']") !== null));
		assert.equal(shown(), "default");
	});
});
