// A reader inside the answer being written, in Safari's reversed column: the answer committed (its anchor becomes its entry's,
// its key and element stay), its run over, a place put back by the chrome, a finger that rests. Nothing of it moves them.
// Chromium scrolls the negative half; Safari's positive positions past the old end are supplied.

import assert from "node:assert/strict";
import { describe, it, type TestContext } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { PlainList } from "../list/plain-list.tsx";

type Row = { readonly key: string; readonly anchor: string; readonly alias?: string; readonly height: number };

const frames = async (count: number) => {
	for (let n = 0; n < count; n++) await new Promise(requestAnimationFrame);
};
const quiet = () => new Promise((done) => setTimeout(done, 400));

async function safariList(t: TestContext) {
	const page = await componentPage({ builtIns: [] });
	const supports = CSS.supports.bind(CSS);
	t.mock.method(CSS, "supports", (key: string, value?: string) =>
		value === undefined ? supports(key) : value === "-apple-system-body" || supports(key, value),
	);
	const scroll = Element.prototype.scrollTo;
	t.mock.method(Element.prototype, "scrollTo", function (this: Element, x: number, y: number) {
		if (y === 1 && getComputedStyle(this).flexDirection === "column-reverse")
			Object.defineProperty(this, "scrollTop", { value: 1 });
		else scroll.call(this, x, y);
	});
	const older: readonly Row[] = Array.from({ length: 20 }, (_, n) => ({ key: `r${n}`, anchor: `r${n}`, height: 160 }));
	const draw = async (last: Row, growing: boolean) => {
		page.render(
			<div style={{ height: 400, display: "flex", flexDirection: "column" }}>
				<PlainList<Row>
					rows={[{ key: "edge", anchor: "edge", height: 20 }, ...older, last]}
					renderRow={(row) => <div style={{ height: row.height }}>{row.key}</div>}
					anchorOf={(row) => row.anchor}
					anchorAliasOf={(row) => row.alias}
					restoreAnchor={() => false}
					deferEarlier
					earlier={false}
					growing={growing}
					onEarlier={() => {}}
					toEndLabel="Scroll to the end"
				/>
			</div>,
		);
		await page.loaded();
		await frames(3);
	};
	return draw;
}

const scrollerOf = () => document.querySelector<HTMLElement>("[data-transcript-scroller]")!;
const topOf = (key: string) =>
	Math.round(document.querySelector(`[data-row-key="${key}"]`)!.getBoundingClientRect().top);

describe("a reader inside the answer being written", () => {
	it("stays as the answer is committed and its run ends", async (t) => {
		const draw = await safariList(t);
		await draw({ key: "a:1", anchor: "a:1", height: 2000 }, true);
		const scroller = scrollerOf();
		scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -600 }));
		scroller.scrollTop = -600;
		await quiet();
		const before = topOf("a:1");
		await draw({ key: "a:1", anchor: "a:1", height: 2900 }, true);
		await quiet();
		assert.equal(topOf("a:1"), before, "as it grows");
		// What iOS 26.5 showed: 24 px come with the commit itself, its foot's 48 after it, then the run is over.
		await draw({ key: "a:1", anchor: "entry:7", alias: "a:1", height: 2924 }, true);
		assert.equal(topOf("a:1"), before, "as it is committed, at once");
		await quiet();
		assert.equal(topOf("a:1"), before, "as it is committed");
		await draw({ key: "a:1", anchor: "entry:7", alias: "a:1", height: 2972 }, true);
		await quiet();
		assert.equal(topOf("a:1"), before, "as its foot comes");
		await draw({ key: "a:1", anchor: "entry:7", alias: "a:1", height: 2972 }, false);
		await quiet();
		assert.equal(topOf("a:1"), before, "as its run ends");
	});

	it("stays as the answer is committed and its run ends in one go", async (t) => {
		const draw = await safariList(t);
		await draw({ key: "a:1", anchor: "a:1", height: 2000 }, true);
		const scroller = scrollerOf();
		scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -600 }));
		scroller.scrollTop = -600;
		await quiet();
		const before = topOf("a:1");
		await draw({ key: "a:1", anchor: "a:1", height: 2900 }, true);
		await draw({ key: "a:1", anchor: "entry:7", alias: "a:1", height: 2940 }, false);
		await quiet();
		assert.equal(topOf("a:1"), before);
	});

	it("stays under a finger that rests, where the chrome has just put the list back", async (t) => {
		const draw = await safariList(t);
		await draw({ key: "a:1", anchor: "a:1", height: 2000 }, true);
		const scroller = scrollerOf();
		// Back: the chrome marks the list, scrolls it, and takes the mark off.
		scroller.dataset.restoring = "";
		await frames(2);
		scroller.scrollTop = -600;
		await frames(3);
		delete scroller.dataset.restoring;
		await quiet();
		const before = topOf("a:1");
		// Words come into the answer with no render of the list.
		const answer = document.querySelector<HTMLElement>('[data-row-key="a:1"] > div')!;
		answer.style.height = "2200px";
		await quiet();
		assert.equal(topOf("a:1"), before, "with no finger");
		scroller.dispatchEvent(new Event("touchstart", { bubbles: true }));
		answer.style.height = "2500px";
		await quiet();
		assert.equal(topOf("a:1"), before, "under the finger");
	});

	it("stays under a finger that was down before the chrome had put the list back", async (t) => {
		const draw = await safariList(t);
		await draw({ key: "a:1", anchor: "a:1", height: 2000 }, true);
		const scroller = scrollerOf();
		scroller.dataset.restoring = "";
		await frames(2);
		scroller.scrollTop = -600;
		await frames(3);
		scroller.dispatchEvent(new Event("touchstart", { bubbles: true }));
		delete scroller.dataset.restoring;
		await frames(2);
		const before = topOf("a:1");
		document.querySelector<HTMLElement>('[data-row-key="a:1"] > div')!.style.height = "2300px";
		await quiet();
		assert.equal(topOf("a:1"), before);
	});
});
