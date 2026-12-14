// The Terminals list's width (`list-width.ts`) on page stand-ins: a stored page slot of the terminals plugin, per
// person on this device, so a width the person set survives a remount (as a plugin reload remounts the pane: from page
// state, its record gone) and a page load (a new page on the old one's storage); a drag moves the border with no write
// and sets the width once, at its end; a full storage throws out of no handler (a key, a drag's end), the width kept
// for the page; the raw key the width had before is ignored.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import type { PageStandIns } from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { useRef } from "react";
import {
	anna,
	dragSplitter,
	Known,
	openedAsAnna,
	remount,
	storageNow,
	withFullStorage,
} from "../../../test/slot-pages.tsx";
import { useListWidth } from "../list-width.ts";

/** Anna's record of the width, as the base names it. */
const RECORD = `pi.page-slot:${anna}:pi.terminals.list-width:`;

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
			<aside data-mount={mount} data-width={width.width ?? "default"} ref={list} />
			{/* biome-ignore lint/a11y/useSemanticElements: the splitter as the frame draws it. */}
			<div
				aria-valuenow={width.measured.now}
				data-splitter=""
				onKeyDown={width.onKeyDown}
				onPointerDown={width.onPointerDown}
				role="separator"
				tabIndex={0}
			/>
		</>
	);
}

/** The width the list shows. */
const shown = () => document.querySelector<HTMLElement>("[data-width]")?.dataset.width;

/** The splitter, once drawn. */
const splitter = () => document.querySelector<HTMLElement>("[data-splitter]")!;

/** Steps the width one key to the start (from the jsdom list's 0 px: 16 px). */
async function widen(page: PageStandIns): Promise<void> {
	splitter().focus();
	await page.user.keyboard("{ArrowLeft}");
}

describe("the Terminals list's width", () => {
	let page: PageStandIns | undefined;
	afterEach(async () => {
		await page?.close(context);
		page = undefined;
	});

	it("survives a remount from page state and a page load from storage, per person on this device", async () => {
		page = await openedAsAnna();
		page.render(<List mount={1} />);
		await waitFor(() => assert.equal(shown(), "default"));
		await widen(page);
		await waitFor(() => assert.equal(shown(), "16"));
		await waitFor(() => assert.equal(JSON.parse(localStorage.getItem(RECORD) ?? "null")?.value, 16));
		const kept = storageNow();
		// The record gone: what the remount shows comes from page state.
		localStorage.removeItem(RECORD);
		await remount(page, <List mount={2} />, "[data-mount='2']");
		assert.equal(shown(), "16", "a remount finds it");
		assert.deepEqual(page.errors, []);
		await page.close(context);
		page = await openedAsAnna(kept);
		page.render(<List mount={3} />);
		await waitFor(() => assert.ok(document.querySelector("[data-mount='3']") !== null));
		assert.equal(shown(), "16", "a page load reads it back");
		assert.deepEqual(page.errors, []);
	});

	it("moves the border with no write while dragged, and keeps the width at the drag's end", async () => {
		page = await openedAsAnna();
		page.render(<List mount={1} />);
		await waitFor(() => assert.equal(shown(), "default"));
		await dragSplitter(splitter(), -50, async () => {
			await waitFor(() => assert.equal(shown(), "50"));
			assert.equal(localStorage.getItem(RECORD), null, "nothing written while it moves");
		});
		await waitFor(() => assert.equal(JSON.parse(localStorage.getItem(RECORD) ?? "null")?.value, 50));
		assert.deepEqual(page.errors, []);
	});

	it("throws out of no handler on a full storage, keeping the width for the page", async () => {
		page = await openedAsAnna();
		const { thrown } = await withFullStorage(async (tried) => {
			page!.render(<List mount={1} />);
			await waitFor(() => assert.equal(shown(), "default"));
			await widen(page!);
			await waitFor(() => assert.equal(shown(), "16"));
			const before = tried.get(RECORD) ?? 0;
			// A drag starts from the list as laid out: jsdom lays out nothing, so from 0 px.
			await dragSplitter(splitter(), -50, async () => {
				await waitFor(() => assert.equal(shown(), "50"));
				assert.equal(tried.get(RECORD) ?? 0, before, "no write tried while it moves");
			});
			await waitFor(() => assert.equal(tried.get(RECORD), before + 1, "one write tried at the drag's end"));
			assert.equal(shown(), "50");
		});
		assert.equal(thrown.length, 0);
		assert.deepEqual(page.errors, []);
	});

	it("ignores the raw key the width was kept under before", async () => {
		page = await openedAsAnna({ "pi.terminals.list-width": "300" });
		page.render(<List mount={1} />);
		await waitFor(() => assert.ok(document.querySelector("[data-mount='1']") !== null));
		assert.equal(shown(), "default");
		assert.deepEqual(page.errors, []);
	});
});
