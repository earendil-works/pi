// The sidebar's width (`rail-width.ts`) in a page: a stored page slot of the coding plugin, per person on this device, so a
// width the person set survives a remount (as a plugin reload remounts the frame: from page state, its record gone) and a
// page load (the page of a case that starts from the record another says is stored); a drag moves the border with no write
// and sets the width once, at its end; a full storage throws out of no handler (a key, a drag's end), the width kept for
// the page; the raw key the width had before is ignored.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PersonId } from "@earendil-works/pi-roam/v1";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { useRef } from "react";
import { dragSplitter, Known, remount, storageNow, storedPage, withFullStorage } from "../../../test/stored-slots.tsx";
import { useRailWidth } from "../rail-width.ts";

/** `person`'s record of the width, as the base names it. */
const recordOf = (person: PersonId) => `pi.page-slot:${person}:pi.coding.rail-width:`;

/** The sidebar and its splitter, once the page knows its person; `mount` marks which mount it is. */
function Sidebar({ mount }: { readonly mount: number }) {
	return (
		<Known>
			<Shown mount={mount} />
		</Known>
	);
}

/** The sidebar and its splitter: the width as the sidebar shows it (`default` for none, drawn 200 px wide). */
function Shown({ mount }: { readonly mount: number }) {
	const sidebar = useRef<HTMLElement>(null);
	const width = useRailWidth(sidebar);
	return (
		<>
			<aside
				data-mount={mount}
				data-width={width.width ?? "default"}
				ref={sidebar}
				style={{ width: width.width ?? 200, height: 20 }}
			/>
			{/* biome-ignore lint/a11y/useSemanticElements: the splitter as the frame draws it. */}
			<div
				aria-valuenow={width.measured}
				data-splitter=""
				onKeyDown={width.onKeyDown}
				onPointerDown={width.onPointerDown}
				role="separator"
				style={{ width: 10, height: 20, touchAction: "none" }}
				tabIndex={0}
			/>
		</>
	);
}

/** The width the sidebar shows. */
const shown = () => document.querySelector<HTMLElement>("[data-width]")?.dataset.width;

/** The splitter, once drawn. */
const splitter = () => document.querySelector<HTMLElement>("[data-splitter]")!;

/** The sidebar in a page whose storage held `storage` before, once drawn; the person's record of the width. */
async function drawn(storage?: Parameters<typeof storedPage>[0]) {
	const page = await storedPage(storage);
	page.render(<Sidebar mount={1} />);
	await waitFor(() => assert.ok(document.querySelector("[data-mount='1']") !== null));
	return { page, record: recordOf(page.person) };
}

/** Steps the width one key to the end: 16 px. */
async function widen(page: ComponentPage): Promise<void> {
	splitter().focus();
	await page.user.keyboard("{ArrowRight}");
}

describe("the sidebar's width", () => {
	it("set, is stored per person on this device, and survives a remount from page state", async () => {
		const { page, record } = await drawn();
		assert.equal(shown(), "default");
		await widen(page);
		await waitFor(() => assert.equal(shown(), "216"));
		await waitFor(() => assert.ok(record in storageNow()));
		const { version, value } = JSON.parse(storageNow()[record]!);
		assert.deepEqual({ version, value }, { version: 1, value: 216 });
		// The record gone: what the remount shows comes from page state.
		localStorage.removeItem(record);
		await remount(page, <Sidebar mount={2} />);
		assert.equal(shown(), "216", "a remount finds it");
	});

	it("is read back by a page load", async () => {
		await drawn((person) => ({ [recordOf(person)]: JSON.stringify({ version: 1, lastUse: 1, value: 216 }) }));
		assert.equal(shown(), "216");
	});

	it("moves the border with no write while dragged, and keeps the width at the drag's end", async () => {
		const { page, record } = await drawn();
		await dragSplitter(page, splitter(), 50, async () => {
			await waitFor(() => assert.equal(shown(), "250"));
			assert.equal(localStorage.getItem(record), null, "nothing written while it moves");
		});
		await waitFor(() => assert.equal(JSON.parse(localStorage.getItem(record) ?? "null")?.value, 250));
	});

	it("throws out of no handler on a full storage, keeping the width for the page", async () => {
		const { page, record } = await drawn();
		const { thrown } = await withFullStorage(async (tried) => {
			await widen(page);
			await waitFor(() => assert.equal(shown(), "216"));
			await waitFor(() => assert.ok(tried.has(record), "a write tried after the key"));
			const before = tried.get(record)!;
			await dragSplitter(page, splitter(), 50, async () => {
				await waitFor(() => assert.equal(shown(), "266"));
				assert.equal(tried.get(record), before, "no write tried while it moves");
			});
			await waitFor(() => assert.equal(tried.get(record), before + 1, "one write tried at the drag's end"));
			assert.equal(shown(), "266");
		});
		assert.equal(thrown.length, 0);
	});

	it("ignores the raw key the width was kept under before", async () => {
		await drawn(() => ({ "pi.coding.rail-width": "300" }));
		assert.equal(shown(), "default");
	});
});
