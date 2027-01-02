// Streaming in a reversed column: history arriving and lines written during a gesture and after it.
// Chromium can do the negative half natively. Supply Safari's positive positions past the old end.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { flushSync } from "react-dom";
import { endTop, startTop } from "../list/edges.ts";
import { PlainList } from "../list/plain-list.tsx";

describe("history above a growing answer", () => {
	for (let run = 0; run < 25; run++) it(`draws above during a flick, keeps the row after it and follows only at the new end ${run} ${navigator.userAgent.match(/Chrome.[0-9.]+/)?.[0]}`, async (t) => {
		const page = await componentPage({ builtIns: [] });
		const supports = CSS.supports.bind(CSS);
		t.mock.method(CSS, "supports", (key: string, value?: string) =>
			value === undefined ? supports(key) : value === "-apple-system-body" || supports(key, value),
		);
		// Supply the capability the list looks for: the positive overflow is reachable.
		const scroll = Element.prototype.scrollTo;
		t.mock.method(Element.prototype, "scrollTo", function (this: Element, x: number, y: number) {
			if (y === 1 && getComputedStyle(this).flexDirection === "column-reverse")
				Object.defineProperty(this, "scrollTop", { value: 1 });
			else scroll.call(this, x, y);
		});
		const rows = [{ key: "edge" }, ...Array.from({ length: 60 }, (_, i) => ({ key: String(i) })), { key: "answer" }];
		const list = (answer: number) => (
			<div style={{ height: 400, display: "flex", flexDirection: "column" }}>
				<PlainList
					rows={rows.slice()}
					renderRow={({ key }) => <div style={{ height: key === "answer" ? answer : 160 }}>{key}</div>}
					anchorOf={(row) => row.key}
					anchorAliasOf={() => undefined}
					restoreAnchor={() => false}
					deferEarlier
					earlier={false}
					growing
					onEarlier={() => {}}
					toEndLabel="Scroll to the end"
				/>
			</div>
		);
		page.render(list(200));
		await page.loaded();
		const scroller = document.querySelector<HTMLElement>("[data-transcript-scroller]")!;
		assert.equal(scroller.scrollTop, 0, "starts on the real end");
		const count = () => scroller.querySelectorAll("[data-row-key]").length;
		const first = count();
		const natural = Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop")!;
		const writes: number[] = [];
		const traces: string[] = [];
		let past: number | undefined;
		Object.defineProperty(scroller, "scrollTop", {
			get: () => past ?? natural.get!.call(scroller),
			set: (value: number) => {
				writes.push(value);
				traces.push(`${value} past ${past} natural ${natural.get!.call(scroller)} w ${scroller.clientWidth} ${new Error().stack}`);
				past = undefined;
				natural.set!.call(scroller, value);
			},
		});
		const move = (value: number) => {
			past = value > 0 ? value : undefined;
			natural.set!.call(scroller, value);
			scroller.dispatchEvent(new Event("scroll"));
		};
		const lift = () => {
			scroller.dispatchEvent(new Event("touchend"));
			scroller.dispatchEvent(new Event("scrollend"));
		};
		const away = () => document.querySelector("[data-transcript-to-end][data-shown]") !== null;
		scroller.dispatchEvent(new Event("touchstart"));
		scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -2400 }));
		const start = startTop(scroller);
		move(-2400);
		const row = scroller.querySelector<HTMLElement>('[data-row-key="45"]')!;
		const y = () => row.getBoundingClientRect().top;
		const before = y();
		page.render(list(700));
		await waitFor(
			() => assert.ok(count() > first && endTop(scroller) === 500, "earlier rows drawn under the finger"),
			{ timeout: 3000 },
		);
		assert.ok(startTop(scroller) < start, "older rows reachable now");
		assert.equal(y(), before, "the reader never moved");
		assert.equal(scroller.dataset.scrollEnd, "500", "Back knows the real end");
		// A newly mounted card can fold in its own effect, before a resize notification.
		const card = scroller.querySelector<HTMLElement>('[data-row-key="30"] > div')!;
		card.style.height = "32px";
		assert.equal(y(), before, "the reader stays put through a fold above");
		lift();
		await waitFor(() => assert.ok(away()), { timeout: 3000 });
		page.render(list(1000));
		await waitFor(() => assert.equal(endTop(scroller), 800), { timeout: 3000 });
		assert.equal(y(), before);
		scroller.dispatchEvent(new Event("touchstart"));
		move(0);
		move(300);
		lift();
		// A tap settles immediately, even though no native scroll event comes at a simulated positive position.
		scroller.dispatchEvent(new Event("touchstart"));
		scroller.dispatchEvent(new Event("touchend"));
		assert.ok(away(), "past zero is not at the end");
		assert.deepEqual(writes, [], "no write while reading " + traces.join("\n"));
		scroller.dispatchEvent(new Event("touchstart"));
		move(800);
		lift();
		await waitFor(() => assert.ok(!away() && scroller.dataset.capped === undefined), { timeout: 3000 });
		assert.equal(scroller.scrollTop, 0, "the real end again");
		assert.equal(scroller.dataset.scrollEnd, undefined);
		assert.deepEqual(writes, [0], "only the settled rebase");

		// WebKit at 450 characters/s: wheel towards 143.90625, two growths before
		// the last step. The browser reports that old end truncated to 143.
		const wheel = (deltaY: number) => scroller.dispatchEvent(new WheelEvent("wheel", { deltaY }));
		wheel(-300);
		move(-300);
		page.render(list(1143.90625));
		await waitFor(() => assert.ok(away() && Number(scroller.dataset.scrollEnd) === 143.90625), { timeout: 3000 });
		// Commit both growths without yielding: on a slow page the wheel would
		// otherwise settle before we can report the browser's last step.
		wheel(600);
		flushSync(() => page.render(list(1183.90625)));
		assert.equal(Number(scroller.dataset.scrollEnd), 183.90625);
		move(142);
		flushSync(() => page.render(list(1224.90625)));
		assert.equal(Number(scroller.dataset.scrollEnd), 224.90625);
		assert.ok(away(), "still short of the old end");
		move(143);
		await waitFor(() => assert.ok(!away(), "the truncated old end landed"), { timeout: 3000 });

		// WebKit rounds a positive end to the next whole pixel. Home can go
		// before the browser settles there, and End before Home settles.
		await waitFor(() => assert.equal(scroller.dataset.capped, undefined), { timeout: 5000 });
		const key = (key: string) => scroller.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
		wheel(-300);
		move(-300);
		flushSync(() => page.render(list(1244.890625)));
		assert.equal(Number(scroller.dataset.scrollEnd), 19.984375);
		key("End");
		move(20);
		key("Home");
		move(-2705);
		flushSync(() => page.render(list(1284.859375)));
		assert.equal(Number(scroller.dataset.scrollEnd), 59.953125);
		assert.ok(away(), "Home left the rounded end");
		key("End");
		flushSync(() => page.render(list(1344.8125)));
		move(-256);
		move(60);
		await waitFor(() => assert.ok(!away(), "the next End reached its old target"), { timeout: 3000 });
	});
});
