// The hidden field under a finger (`pointer-input.ts`), on a faked screen: a quick tap on a blank spot keeps its target,
// so the browser clicks there and the terminal takes the focus; a finger that rests gets the field, for Paste, before the
// browser's long press; one that moves, or that rests on output, gets none. What a browser makes of it (the click, its
// menus) is the phone's to show.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { PointerInput, type PointerSink } from "../pointer-input.ts";

/** The hidden field as far as the pointer touches it: whether it lies under the finger, and the focuses it got. */
class Field {
	menu = false;
	focuses = 0;
	readonly style = { transform: "" };
	readonly offsetLeft = 0;
	readonly offsetTop = 0;
	toggleAttribute(_name: string, on: boolean): void {
		this.menu = on;
	}
	removeAttribute(): void {
		this.menu = false;
	}
	hasAttribute(): boolean {
		return this.menu;
	}
	focus(): void {
		this.focuses++;
	}
}

describe("a finger on the terminal's screen", () => {
	let field: Field;
	let area: EventTarget;
	let input: PointerInput;
	/** Whether the finger is on output text. */
	let text: boolean;

	beforeEach(() => {
		mock.timers.enable({ apis: ["setTimeout"] });
		// Each touch stops a fling; none runs here.
		Object.assign(globalThis, { cancelAnimationFrame: () => {} });
		field = new Field();
		text = false;
		area = Object.assign(new EventTarget(), {
			getBoundingClientRect: () => ({ left: 0, top: 0 }),
			setPointerCapture: () => {},
		});
		const sink = {
			vt: () => undefined,
			screen: { textAt: () => text, shownCell: { width: 8, height: 16 } },
			content: {},
			input: { kind: "act", field },
			selected: () => false,
			pans: () => false,
			scrolled: () => {},
		};
		// Casts: the parts of the page the pointer touches here, no more.
		input = new PointerInput(area as HTMLElement, sink as unknown as PointerSink);
	});

	afterEach(() => {
		input.stop();
		Reflect.deleteProperty(globalThis, "cancelAnimationFrame");
		mock.timers.reset();
	});

	const finger = (type: string, x = 40, y = 40) => {
		area.dispatchEvent(
			Object.assign(new Event(type), {
				pointerType: "touch",
				pointerId: 1,
				isPrimary: true,
				clientX: x,
				clientY: y,
			}),
		);
	};

	it("tapping a blank spot never has the field under it, nor after it lifted", () => {
		finger("pointerdown");
		assert.equal(field.menu, false);
		mock.timers.tick(150);
		assert.equal(field.menu, false);
		finger("pointerup");
		mock.timers.tick(1_000);
		assert.deepEqual([field.menu, field.focuses], [false, 0]);
	});

	it("resting on a blank spot gets the field before the long press, focused with it, and keeps it for Paste", () => {
		finger("pointerdown");
		mock.timers.tick(200);
		assert.deepEqual([field.menu, field.focuses], [true, 0]);
		mock.timers.tick(150);
		assert.deepEqual([field.menu, field.focuses], [true, 1]);
		finger("pointerup");
		assert.equal(field.menu, true);
	});

	it("scrolling before the moment is over, or resting on output, gets none", () => {
		finger("pointerdown");
		finger("pointermove", 40, 80);
		mock.timers.tick(1_000);
		assert.deepEqual([field.menu, field.focuses], [false, 0]);
		finger("pointercancel", 40, 80);
		text = true;
		finger("pointerdown");
		mock.timers.tick(1_000);
		assert.deepEqual([field.menu, field.focuses], [false, 0]);
	});
});
