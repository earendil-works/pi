// The wheel held by the page (`list/held-wheel.ts`): a turn moves the list by what its events say, stays the list's until
// it rests, and leaves alone what isn't the list's. The events are made here: no browser scrolls by them on its own.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { HeldWheel, holdsWheel } from "../list/held-wheel.ts";

const frames = async (count: number) => {
	for (let n = 0; n < count; n++) await new Promise(requestAnimationFrame);
};
const rest = () => new Promise((done) => setTimeout(done, 230));

/** Turns the wheel over `target`; whether the page took the event. */
function turn(target: Element, step: WheelEventInit): boolean {
	const event = new window.WheelEvent("wheel", { bubbles: true, cancelable: true, ...step });
	target.dispatchEvent(event);
	return event.defaultPrevented;
}

describe("the wheel held by the page", () => {
	let scroller: HTMLElement;
	let row: HTMLElement;
	let wheel: HeldWheel;
	let range: readonly [number, number] | undefined;

	beforeEach(() => {
		range = undefined;
		document.body.innerHTML = `<div style="height:300px;overflow-y:auto"><div style="height:5000px">
			<p>row</p><div data-box style="height:100px;overflow-y:auto"><div style="height:400px"></div></div>
			<div data-code style="overflow-x:auto"><pre style="width:3000px">code</pre></div></div></div>`;
		scroller = document.body.firstElementChild as HTMLElement;
		row = scroller.querySelector("p")!;
		scroller.scrollTop = 1000;
		wheel = new HeldWheel(scroller, {
			at: () => scroller.scrollTop,
			range: () => range ?? [0, scroller.scrollHeight - scroller.clientHeight],
			go: (at) => {
				scroller.scrollTop = at;
			},
		});
	});

	afterEach(() => {
		wheel.stop();
		document.body.innerHTML = "";
	});

	it("moves the list by what the events of a trackpad say, the first one at once", async () => {
		assert.equal(turn(row, { deltaY: 2 }), true, "the browser doesn't scroll by it too");
		assert.equal(scroller.scrollTop, 1002, "no frame waited for");
		for (let n = 0; n < 20; n++) {
			turn(row, { deltaY: 10.25 });
			await frames(1);
		}
		await frames(2);
		assert.equal(scroller.scrollTop, 1207, "parts of a pixel add up");
	});

	it("goes over a notch in some frames, and the whole of it", async () => {
		turn(row, { deltaY: -100 });
		assert.ok(scroller.scrollTop > 930 && scroller.scrollTop < 1000, `a part at once: ${scroller.scrollTop}`);
		await frames(20);
		assert.equal(scroller.scrollTop, 900);
	});

	it("stops at the ends, as they are at each step", async () => {
		range = [990, 1005];
		turn(row, { deltaY: 3 });
		turn(row, { deltaY: 400 });
		await frames(20);
		assert.equal(scroller.scrollTop, 1005);
		range = [900, 1100];
		turn(row, { deltaY: 10 });
		await frames(20);
		assert.equal(scroller.scrollTop, 1015, "rows came in below: on from there, by the new step alone");
	});

	it("goes on from where the list put itself in a turn", async () => {
		turn(row, { deltaY: 2 });
		await frames(1);
		scroller.scrollTop = 3000;
		turn(row, { deltaY: 5 });
		await frames(2);
		assert.equal(scroller.scrollTop, 3005);
	});

	it("keeps a turn begun on the list, whatever comes up under the pointer, until the wheel rests", async () => {
		const tip = document.body.appendChild(document.createElement("div"));
		turn(row, { deltaY: 2 });
		await frames(1);
		assert.equal(turn(tip, { deltaY: 8 }), true);
		// A line with steps that takes what passes over it.
		row.addEventListener("wheel", (event) => event.preventDefault(), { once: true });
		turn(row, { deltaY: 8 });
		await frames(2);
		assert.equal(scroller.scrollTop, 1018);
		await rest();
		assert.equal(turn(tip, { deltaY: 8 }), false, "a new turn there isn't the list's");
		await frames(2);
		assert.equal(scroller.scrollTop, 1018);
	});

	it("leaves alone a pinch, a sideways turn, one a row took, and one over what scrolls by itself", async () => {
		const box = scroller.querySelector<HTMLElement>("[data-box]")!;
		const turns: readonly [string, Element, WheelEventInit][] = [
			["a pinch", row, { deltaY: 8, ctrlKey: true }],
			["sideways in wide code", scroller.querySelector("pre")!, { deltaX: 9, deltaY: 4 }],
			["down in a box with room below", box.firstElementChild!, { deltaY: 8 }],
			["what the browser scrolls by already", row, { deltaY: 8, cancelable: false }],
		];
		for (const [what, target, step] of turns) {
			assert.equal(turn(target, step), false, what);
			await rest();
		}
		let taken = 0;
		const take = (event: Event) => {
			taken++;
			event.preventDefault();
		};
		row.addEventListener("wheel", take);
		turn(row, { deltaY: 8 });
		row.removeEventListener("wheel", take);
		turn(row, { deltaY: 8 });
		await frames(2);
		assert.deepEqual([scroller.scrollTop, taken], [1000, 1], "a turn a row took is the row's to its end");
		await rest();
		assert.equal(turn(box.firstElementChild!, { deltaY: -8 }), true, "up, the box has nowhere to go: the list does");
	});

	it("drops what is left of a notch as the reader goes on by another way", async () => {
		turn(row, { deltaY: 400 });
		row.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Home", bubbles: true }));
		scroller.scrollTop = 0;
		await frames(5);
		assert.equal(scroller.scrollTop, 0);
	});

	it("takes a turn over what lies on the list (the button to the end) as one on it, once", async () => {
		const overlay = document.body.appendChild(document.createElement("div"));
		overlay.innerHTML = "<button>To the end</button>";
		const button = overlay.firstElementChild!;
		assert.equal(turn(button, { deltaY: 8 }), false, "nothing of the list's that it doesn't know of");
		await rest();
		wheel.stop();
		const go = (at: number) => {
			scroller.scrollTop = at;
		};
		wheel = new HeldWheel(scroller, { at: () => scroller.scrollTop, range: () => [0, 4700], go }, overlay);
		assert.equal(turn(button, { deltaY: 3 }), true);
		turn(row, { deltaY: 5 });
		await frames(2);
		assert.equal(scroller.scrollTop, 1008);
	});

	it("lets go of the wheel once it is stopped", () => {
		wheel.stop();
		assert.equal(turn(row, { deltaY: 8 }), false);
	});

	it("is on only where it was asked for, in Safari on a Mac", () => {
		const supports = CSS.supports;
		const platform = Object.getOwnPropertyDescriptor(Navigator.prototype, "platform")!;
		const on = (machine: string, webkit: boolean) => {
			Object.defineProperty(Navigator.prototype, "platform", { configurable: true, get: () => machine });
			CSS.supports = ((a: string, b?: string) => (b === "-apple-system-body" ? webkit : supports(a, b!))) as never;
			return holdsWheel();
		};
		try {
			assert.equal(on("MacIntel", true), false, "off by itself");
			localStorage.setItem("pi.transcript.held-wheel", "on");
			assert.equal(on("MacIntel", true), true);
			assert.equal(on("MacIntel", false), false, "Chrome on a Mac");
			assert.equal(on("iPhone", true), false);
		} finally {
			localStorage.removeItem("pi.transcript.held-wheel");
			CSS.supports = supports;
			Object.defineProperty(Navigator.prototype, "platform", platform);
		}
	});
});
