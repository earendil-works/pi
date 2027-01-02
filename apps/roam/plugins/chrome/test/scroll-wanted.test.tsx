// A list standing on its end that Back put as near its reader's place as its rows allow (`scrollers.ts`, `restore.ts`):
// it is asked for the first row they saw, also where a later one is drawn already; and it is put there although the
// position slipped meanwhile, as WebKit lets it where a piece of a line is swapped for another. Once it is there, it stays
// while the page draws on in that frame: rows below growing, the list getting shorter.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { type KeptScroller, Scrollers } from "../scrollers.ts";

const VIEW = 100;
const ROW = 80;

/** The list, its rows from `from` to 9 drawn. */
async function listOf(from: number) {
	const page = await componentPage({ builtIns: [] });
	page.render(
		<main>
			<div
				data-list=""
				style={{
					height: VIEW,
					display: "flex",
					flexDirection: "column-reverse",
					overflow: "auto",
					overflowAnchor: "none",
				}}
			>
				<div style={{ flex: "none" }} />
			</div>
		</main>,
	);
	await page.loaded();
	const list = document.querySelector<HTMLElement>("[data-list]")!;
	const main = list.parentElement!;
	const draw = (first: number) => {
		const rows = Array.from({ length: 10 - first }, (_, at) => {
			const row = document.createElement("div");
			row.style.height = `${ROW}px`;
			row.dataset.scrollAnchor = `entry:${first + at}`;
			row.append(document.createElement("code"));
			return row;
		});
		list.firstElementChild!.replaceChildren(...rows);
	};
	draw(0);
	const scrollers = new Scrollers(main);
	// Row 4's upper half above the view, row 5 below it.
	list.scrollTop = -(5 * ROW + ROW / 2 - VIEW + ROW / 2);
	await new Promise((resolve) => list.addEventListener("scroll", resolve, { once: true }));
	const kept: readonly KeptScroller[] = scrollers.take();
	const seen = kept[0]![4].map(([key]) => key);
	const top = (key: string) =>
		list.querySelector(`[data-scroll-anchor="${key}"]`)!.getBoundingClientRect().top -
		list.getBoundingClientRect().top;
	const at = top(seen[0]!);
	draw(from);
	list.scrollTop = 0;
	return { list, scrollers, kept, seen, draw, top, at };
}

/** The last row, twice as high. */
function grow(list: HTMLElement): void {
	list.querySelector<HTMLElement>('[data-scroll-anchor="entry:9"]')!.style.height = `${2 * ROW}px`;
}

/** What stands below the list (a composer) comes in. */
function shorten(list: HTMLElement): void {
	list.style.height = `${VIEW - 40}px`;
}

describe("Back to a list that drew too few rows yet", () => {
	it("asks for the first row they saw, also where a later one is drawn", async () => {
		const { list, scrollers, kept, seen, draw, top, at } = await listOf(6);
		try {
			assert.ok(seen.length >= 2, `rows seen: ${seen}`);
			draw(Number(seen[1]!.slice("entry:".length)));
			scrollers.restore(kept);
			assert.equal(list.dataset.scrollWanted, seen[0]);
			draw(0);
			await waitFor(() => assert.equal(list.dataset.restoring, undefined, "reached"));
			assert.ok(Math.abs(top(seen[0]!) - at) < 1, `${top(seen[0]!)} for ${at}`);
			assert.equal(list.dataset.scrollWanted, undefined);
		} finally {
			scrollers.close();
		}
	});

	for (const growing of [false, true])
		it(`goes on where a piece of a row swapped for another let the position slip${growing ? ", an answer growing below" : ""}`, async () => {
			const { list, scrollers, kept, seen, draw, top, at } = await listOf(7);
			try {
				// The list says where its end is now: below zero's, as an answer grows (`data-scroll-end`).
				if (growing) Object.assign(list.dataset, { followsEnd: "", scrollEnd: "300" });
				scrollers.restore(kept);
				const edge = list.scrollTop;
				assert.ok(edge < 0, "as far up as it goes");
				// What WebKit does inside one layout: shorter, clamped, as long as before.
				const code = list.querySelector("code")!;
				code.replaceWith(document.createElement("button"));
				list.scrollTop = edge + 60;
				await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
				assert.equal(list.dataset.restoring, "", "nobody scrolled it");
				assert.equal(list.scrollTop, edge, "as far up again");
				draw(0);
				await waitFor(() => assert.equal(list.dataset.restoring, undefined, "reached"));
				assert.ok(Math.abs(top(seen[0]!) - at) < 1, `${top(seen[0]!)} for ${at}`);
			} finally {
				scrollers.close();
			}
		});

	for (const [what, act] of [
		["a view's scroll", (list: HTMLElement) => list.scrollBy(0, 60)],
		[
			"a list going to its end as it changes",
			(list: HTMLElement) => {
				list.querySelector("code")!.replaceWith(document.createElement("button"));
				list.scrollTop = 0;
			},
		],
	] as const)
		it(`still gives way to ${what}`, async () => {
			const { list, scrollers, kept } = await listOf(7);
			try {
				scrollers.restore(kept);
				act(list);
				const there = list.scrollTop;
				await waitFor(() => assert.equal(list.dataset.restoring, undefined, "ended"));
				assert.equal(list.scrollTop, there);
			} finally {
				scrollers.close();
			}
		});

	it("follows a clamp to shorter content, which the list standing on its end has above", async () => {
		const { list, scrollers, kept, seen, draw, top, at } = await listOf(6);
		try {
			scrollers.restore(kept);
			draw(7);
			await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
			assert.equal(list.dataset.restoring, "", "goes on waiting");
			draw(0);
			await waitFor(() => assert.equal(list.dataset.restoring, undefined, "reached"));
			assert.ok(Math.abs(top(seen[0]!) - at) < 1, `${top(seen[0]!)} for ${at}`);
		} finally {
			scrollers.close();
		}
	});

	for (const [what, act] of [
		["a row below grows", (list: HTMLElement) => grow(list)],
		["the list gets shorter", (list: HTMLElement) => shorten(list)],
		[
			"both, one after the other",
			(list: HTMLElement) => {
				shorten(list);
				requestAnimationFrame(() => grow(list));
			},
		],
	] as const)
		it(`holds the row while the page still draws: ${what}`, async () => {
			const { list, scrollers, kept, seen, top, at } = await listOf(0);
			try {
				scrollers.restore(kept);
				assert.equal(list.dataset.restoring, "");
				assert.ok(Math.abs(top(seen[0]!) - at) < 1, "there at once");
				await Promise.resolve();
				act(list);
				assert.ok(Math.abs(top(seen[0]!) - at) > 30, "moved");
				await waitFor(() => assert.equal(list.dataset.restoring, undefined, "done"));
				assert.ok(Math.abs(top(seen[0]!) - at) < 1, `${top(seen[0]!)} for ${at}`);
			} finally {
				scrollers.close();
			}
		});

	it("leaves a list somebody scrolled before the next frame where they did", async () => {
		const { list, scrollers, kept } = await listOf(0);
		try {
			scrollers.restore(kept);
			list.scrollBy(0, 60);
			const there = list.scrollTop;
			await waitFor(() => assert.equal(list.dataset.restoring, undefined, "done"));
			assert.equal(list.scrollTop, there);
		} finally {
			scrollers.close();
		}
	});
});
