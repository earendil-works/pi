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
		it(`goes on where a piece of a row swapped for another or a height passing by let the position slip${growing ? ", an answer growing below" : ""}`, async () => {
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
		["their wheel", (list: HTMLElement) => void list.dispatchEvent(new WheelEvent("wheel", { deltaY: 60 }))],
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

	for (const byRow of [true, false])
		it(`follows a clamp to shorter content, above in a list on its end (${byRow ? "by its rows" : "by the position"})`, async () => {
			const { list, scrollers, kept, seen, draw, top, at } = await listOf(6);
			try {
				scrollers.restore(byRow ? kept : kept.map(([place, y, x, end]) => [place, y, x, end, []]));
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

	it("paints no frame with the row elsewhere as a row below grows late in one", async () => {
		const { list, scrollers, kept, seen, top, at } = await listOf(0);
		const painted: number[] = [];
		// After the frame's layout: a size observer made last runs last.
		const look = new ResizeObserver(() => painted.push(top(seen[0]!) - at));
		const probe = document.body.appendChild(document.createElement("div"));
		try {
			scrollers.restore(kept);
			let frames = 0;
			await new Promise<void>((done) => {
				const frame = () => {
					// After the restore's own look in this frame.
					probe.style.height = `${++frames}px`;
					if (frames === 1) {
						look.observe(probe);
						requestAnimationFrame(() => requestAnimationFrame(frame));
						grow(list);
					} else done();
				};
				requestAnimationFrame(frame);
			});
			assert.ok(painted.length > 0);
			assert.deepEqual(
				painted.filter((off) => Math.abs(off) >= 1),
				[],
				"no frame painted it elsewhere",
			);
		} finally {
			look.disconnect();
			probe.remove();
			scrollers.close();
		}
	});

	it("leaves a list somebody scrolled before the next frame where they did", async () => {
		const { list, scrollers, kept } = await listOf(0);
		try {
			scrollers.restore(kept);
			list.scrollBy(0, -60);
			const there = list.scrollTop;
			await waitFor(() => assert.equal(list.dataset.restoring, undefined, "done"));
			assert.equal(list.scrollTop, there);
		} finally {
			scrollers.close();
		}
	});

	const frames = async (count: number) => {
		for (let at = 0; at < count; at++) await new Promise((resolve) => requestAnimationFrame(resolve));
	};

	it("holds the row, by the name it had too, as what came while they were away is drawn later", async () => {
		const { list, scrollers, kept, seen, top, at } = await listOf(0);
		try {
			// One long answer fills the view: no other row to go by.
			scrollers.restore(kept.map(([place, y, x, end, rows]) => [place, y, x, end, rows.slice(0, 1)]));
			// The list drew what it knew when they left. Now the answer they read in is whole: a message of its own, longer.
			await frames(8);
			const row = list.querySelector<HTMLElement>(`[data-scroll-anchor="${seen[0]}"]`)!;
			row.dataset.scrollAnchor = "entry:ended";
			grow(list);
			// As the transcript's list does (`plain-list.tsx`): the old name on an empty element filling the row, while asked for.
			if (list.dataset.scrollWanted === seen[0]) {
				row.style.position = "relative";
				const alias = row.appendChild(document.createElement("span"));
				alias.ariaHidden = "true";
				alias.style.cssText = "position: absolute; inset: 0";
				alias.dataset.scrollAnchor = seen[0];
			}
			await waitFor(() => assert.equal(list.dataset.restoring, undefined, "let go of once it is quiet"));
			assert.ok(Math.abs(top("entry:ended") - at) < 1, `by the name it had: ${top("entry:ended")} for ${at}`);
			assert.equal(list.dataset.scrollWanted, undefined);
		} finally {
			scrollers.close();
		}
	});

	it("lets go of the row at their first input, and where the list never gets quiet", async () => {
		const { list, scrollers, kept } = await listOf(0);
		const last = list.querySelector<HTMLElement>('[data-scroll-anchor="entry:9"]')!;
		const writing = setInterval(() => {
			last.style.height = `${last.offsetHeight + 1}px`;
		}, 4);
		try {
			scrollers.restore(kept);
			await frames(8);
			assert.equal(list.dataset.restoring, "");
			list.dispatchEvent(new WheelEvent("wheel", { deltaY: -10 }));
			assert.equal(list.dataset.restoring, undefined, "their wheel");
			scrollers.restore(kept);
			document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
			assert.equal(list.dataset.restoring, undefined, "a press beside the list: its button to the end");
			scrollers.restore(kept);
			assert.equal(list.dataset.restoring, "");
			// Its list takes over knowing where it stands: no scroll of the restore's is still to be told.
			let after = 0;
			const marks = new MutationObserver(() => list.addEventListener("scroll", () => after++));
			marks.observe(list, { attributes: true, attributeFilter: ["data-restoring"] });
			await waitFor(() => assert.equal(list.dataset.restoring, undefined, "a list goes on by itself"), {
				timeout: 4500,
			});
			await frames(3);
			marks.disconnect();
			assert.equal(after, 0, "scrolls told after it let go");
		} finally {
			clearInterval(writing);
			scrollers.close();
		}
	});

	it("puts them back at the paragraph they read in a long row, whatever is above it in there now", async () => {
		const { list, scrollers } = await listOf(0);
		try {
			const draw = (first: number) => {
				const article = document.createElement("article");
				for (let at = 0; at < 12; at++) {
					const paragraph = article.appendChild(document.createElement("p"));
					paragraph.style.cssText = `margin: 0; height: ${at === 0 ? first : 60}px`;
					paragraph.textContent = `Paragraph ${at}`;
				}
				const row = document.createElement("div");
				row.dataset.scrollAnchor = "entry:long";
				row.append(article);
				list.firstElementChild!.replaceChildren(row);
			};
			const read = () =>
				list.querySelectorAll("p")[6]!.getBoundingClientRect().top - list.getBoundingClientRect().top;
			draw(300);
			list.scrollTop += read() + 25;
			await new Promise((resolve) => list.addEventListener("scroll", resolve, { once: true }));
			assert.equal(Math.round(read()), -25);
			const kept = scrollers.take();
			draw(120);
			list.scrollTop = 0;
			scrollers.restore(kept);
			assert.equal(Math.round(read()), -25, "by what was read in it");
		} finally {
			scrollers.close();
		}
	});
});
