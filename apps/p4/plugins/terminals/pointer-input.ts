// A terminal's mouse, wheel and fingers. Mouse buttons and the wheel go to a program that tracks the mouse, as in a
// terminal; Shift keeps the browser's text selection. Scrolling is Ghostty's: wheel events for a program tracking the
// mouse, arrow keys for a full-screen program that doesn't (alternate scroll mode), else the scrollback. A finger taps,
// scrolls (and flings on lifting), or long-presses: on output text the long press is the browser's own (word selection,
// handles, Copy); on a blank spot the hidden field goes under the finger first, so the browser offers Paste into it.
// On "$ ls -la", a long press on "ls" selects "ls"; one right of the prompt's end gets the Paste menu. Never cancel a
// touch's pointerdown or contextmenu: that takes the long press's selection and menus away.

import type { MouseInput, VtTerminal } from "./ghostty.ts";
import type { Screen } from "./screen.ts";

/** What the pointer acts on: the shown terminal, its screen, the hidden field, and how input and scrolls go out. */
export type PointerSink = {
	readonly vt: () => VtTerminal | undefined;
	readonly screen: Screen;
	/** The element the terminal's content is drawn in (mouse positions are relative to it). */
	readonly content: HTMLElement;
	readonly field: HTMLTextAreaElement;
	readonly send: (bytes: Uint8Array) => void;
	/** Sends an arrow key, for a full-screen program's scrolling. */
	readonly arrow: (code: "ArrowUp" | "ArrowDown") => void;
	/** Whether output is selected now (a touch leaves it to the browser's Copy). */
	readonly selected: () => boolean;
	/** The viewport moved in the scrollback, or the person scrolled: draw (and stop holding a selection). */
	readonly scrolled: () => void;
};

/** A touch held this long without moving is a long press (before Chrome's own, about 400 to 500 ms). */
const LONG_PRESS_MS = 350;

/** A finger moving less than this many pixels is still a tap or a long press. */
const TAP_SLOP = 8;

/** At most this many rows scroll per event (a fast fling sends many). */
const MAX_STEPS = 10;

/** The finger on the screen: where it went down, whether it moved or long-pressed, its last place and speed. */
type Touch = {
	readonly id: number;
	readonly start: { readonly x: number; readonly y: number };
	moved: boolean;
	longPressed: boolean;
	x: number;
	y: number;
	time: number;
	/** Pixels per millisecond, positive while moving up. */
	velocity: number;
};

/** Modifier keys held during a scroll. */
type Mods = { readonly shift: boolean; readonly ctrl: boolean; readonly alt: boolean };

const NO_MODS: Mods = { shift: false, ctrl: false, alt: false };

/** The pointer of one terminal view, listening on its `area` (the screen with the field). */
export class PointerInput {
	readonly #area: HTMLElement;
	readonly #sink: PointerSink;
	readonly #removers: (() => void)[] = [];
	/** The mouse button held down in the program (presses it was sent). */
	#pressed: MouseInput["button"];
	#touch: Touch | undefined;
	#longPress: ReturnType<typeof setTimeout> | undefined;
	#fling = 0;
	/** Pixels scrolled short of a row. */
	#scrolled = 0;

	constructor(area: HTMLElement, sink: PointerSink) {
		this.#area = area;
		this.#sink = sink;
		this.#on("pointerdown", (event) => this.#down(event as PointerEvent));
		this.#on("pointermove", (event) => this.#move(event as PointerEvent));
		this.#on("pointerup", (event) => this.#up(event as PointerEvent));
		this.#on("pointercancel", () => this.#cancel());
		this.#on("contextmenu", (event) => this.#contextMenu(event as PointerEvent));
		this.#on("wheel", (event) => {
			const wheel = event as WheelEvent;
			// Fingers and the wheel scroll the terminal itself, never the page.
			wheel.preventDefault();
			this.scroll(
				wheel.deltaY,
				{ x: wheel.clientX, y: wheel.clientY },
				{
					shift: wheel.shiftKey,
					ctrl: wheel.ctrlKey,
					alt: wheel.altKey,
				},
			);
		});
	}

	/** Whether the field sits under a finger for the browser's Paste menu (it then doesn't follow the cursor). */
	get menu(): boolean {
		return this.#sink.field.hasAttribute("data-native-menu");
	}

	/** Stops a fling (typing returns to the bottom). */
	stopFling(): void {
		cancelAnimationFrame(this.#fling);
		this.#fling = 0;
	}

	/** Removes the listeners and stops what runs. */
	stop(): void {
		clearTimeout(this.#longPress);
		this.stopFling();
		for (const remove of this.#removers) remove();
	}

	/** Scrolls by `pixels` (up is negative) at the point `at` of the window (see the file's head). */
	scroll(pixels: number, at: { readonly x: number; readonly y: number }, mods: Mods): void {
		const vt = this.#sink.vt();
		if (vt === undefined) return;
		const height = this.#sink.screen.cell.height;
		this.#scrolled += pixels;
		const rows = Math.trunc(this.#scrolled / height);
		this.#sink.scrolled();
		if (rows === 0) return;
		this.#scrolled -= rows * height;
		const steps = Math.min(Math.abs(rows), MAX_STEPS);
		if (vt.mouseTracking()) {
			const button = rows < 0 ? "wheelUp" : "wheelDown";
			for (let step = 0; step < steps; step++)
				this.#mouse({ action: "press", button }, { clientX: at.x, clientY: at.y, ...modsOf(mods) });
			return;
		}
		if (vt.alternateScreen() && vt.mode(1007)) {
			for (let step = 0; step < steps; step++) this.#sink.arrow(rows < 0 ? "ArrowUp" : "ArrowDown");
			return;
		}
		vt.scroll(rows);
	}

	#on(type: string, listener: (event: Event) => void): void {
		const options = type === "wheel" ? { passive: false } : undefined;
		this.#area.addEventListener(type, listener, options);
		this.#removers.push(() => this.#area.removeEventListener(type, listener));
	}

	/** Sends a mouse event at a point of the window to a program tracking the mouse; whether it tracks it. */
	#mouse(
		input: Pick<MouseInput, "action" | "button">,
		at: {
			readonly clientX: number;
			readonly clientY: number;
			readonly shiftKey: boolean;
			readonly ctrlKey: boolean;
			readonly altKey: boolean;
		},
	): boolean {
		const vt = this.#sink.vt();
		if (vt === undefined || !vt.mouseTracking()) return false;
		const box = this.#sink.content.getBoundingClientRect();
		const { cell } = this.#sink.screen;
		const bytes = vt.encodeMouse({
			...input,
			x: at.clientX - box.left,
			y: at.clientY - box.top,
			width: box.width,
			height: box.height,
			cellWidth: cell.width,
			cellHeight: cell.height,
			shift: at.shiftKey,
			ctrl: at.ctrlKey,
			alt: at.altKey,
		});
		if (bytes !== undefined) this.#sink.send(bytes);
		return true;
	}

	#down(event: PointerEvent): void {
		if (event.pointerType === "touch") {
			this.#touchDown(event);
			return;
		}
		if (event.shiftKey || this.#sink.vt()?.mouseTracking() !== true) return;
		const button = (["left", "middle", "right"] as const)[event.button];
		if (button === undefined) return;
		// No text selection while the program has the mouse.
		event.preventDefault();
		this.#sink.content.setPointerCapture(event.pointerId);
		this.#pressed = button;
		this.#mouse({ action: "press", button }, event);
	}

	#touchDown(event: PointerEvent): void {
		this.stopFling();
		clearTimeout(this.#longPress);
		this.#endMenu();
		// A second finger ends the scroll; an output selection is the browser's (its Copy menu and handles).
		if (!event.isPrimary || this.#sink.selected()) {
			this.#touch = undefined;
			return;
		}
		this.#scrolled = 0;
		const { clientX: x, clientY: y } = event;
		const touch: Touch = {
			id: event.pointerId,
			start: { x, y },
			moved: false,
			longPressed: false,
			x,
			y,
			time: event.timeStamp,
			velocity: 0,
		};
		this.#touch = touch;
		// On output text the long press is the browser's: the field must not be there, or it selects in the (empty) field
		// and offers only Paste. On a blank spot the field goes under the finger before the browser's long-press deadline.
		const text = this.#sink.screen.textAt(x, y);
		if (!text) this.#menuAt(x, y);
		// A long press neither scrolls when the finger then moves (it extends the selection) nor taps on lifting.
		this.#longPress = setTimeout(() => {
			if (this.#touch !== touch || touch.moved || this.#sink.selected()) return;
			touch.longPressed = true;
			if (!text) this.#sink.field.focus({ preventScroll: true });
		}, LONG_PRESS_MS);
	}

	#move(event: PointerEvent): void {
		if (event.pointerType !== "touch") {
			this.#mouse({ action: "motion", ...(this.#pressed === undefined ? {} : { button: this.#pressed }) }, event);
			return;
		}
		const touch = this.#touch;
		if (touch === undefined || event.pointerId !== touch.id || touch.longPressed) return;
		if (!touch.moved && Math.hypot(event.clientX - touch.start.x, event.clientY - touch.start.y) <= TAP_SLOP) return;
		clearTimeout(this.#longPress);
		this.#endMenu();
		// Captured only once it moves: rows can be replaced while scrolling, but a capture during a still long press
		// interferes with Chrome's text menu.
		if (!touch.moved) this.#area.setPointerCapture(event.pointerId);
		touch.moved = true;
		const pixels = touch.y - event.clientY;
		// Mostly the latest movement, so a finger that slows down before lifting doesn't fling.
		touch.velocity = 0.8 * (pixels / Math.max(1, event.timeStamp - touch.time)) + 0.2 * touch.velocity;
		touch.x = event.clientX;
		touch.y = event.clientY;
		touch.time = event.timeStamp;
		this.scroll(pixels, touch, NO_MODS);
	}

	#up(event: PointerEvent): void {
		if (event.pointerType !== "touch") {
			const button = this.#pressed;
			if (button === undefined) return;
			this.#pressed = undefined;
			this.#mouse({ action: "release", button }, event);
			return;
		}
		const touch = this.#touch;
		if (touch === undefined || event.pointerId !== touch.id) return;
		this.#touch = undefined;
		clearTimeout(this.#longPress);
		if (touch.longPressed) return;
		this.#endMenu();
		if (touch.moved) this.#coast(touch, event.timeStamp);
		else if (this.#mouse({ action: "press", button: "left" }, event))
			this.#mouse({ action: "release", button: "left" }, event);
	}

	#cancel(): void {
		clearTimeout(this.#longPress);
		if (this.#touch?.longPressed !== true) this.#endMenu();
		this.#pressed = undefined;
		this.#touch = undefined;
	}

	/**
	 * The right button goes to a program tracking the mouse. A long press (a touch) is never a right button: cancelling
	 * it would take the selection's Copy or the field's Paste menu away.
	 */
	#contextMenu(event: PointerEvent): void {
		if (event.pointerType === "touch" || this.menu || this.#sink.selected() || event.shiftKey) return;
		if (this.#sink.vt()?.mouseTracking() === true) event.preventDefault();
	}

	/** A finger lifted while moving keeps scrolling, slowing down, until the next touch or input. */
	#coast(touch: Touch, now: number): void {
		if (now - touch.time > 80 || Math.abs(touch.velocity) < 0.3) return;
		let velocity = touch.velocity;
		let last = performance.now();
		const step = (time: number) => {
			const elapsed = Math.max(0, time - last);
			last = time;
			velocity *= 0.996 ** elapsed;
			if (Math.abs(velocity) < 0.05 || this.#sink.vt() === undefined) {
				this.#fling = 0;
				return;
			}
			this.scroll(velocity * elapsed, touch, NO_MODS);
			this.#fling = requestAnimationFrame(step);
		};
		this.#fling = requestAnimationFrame(step);
	}

	/** Puts the field under the point `x`, `y` of the window, hit-testable for the browser's Paste menu. */
	#menuAt(x: number, y: number): void {
		const field = this.#sink.field;
		const box = this.#area.getBoundingClientRect();
		field.toggleAttribute("data-native-menu", true);
		// The field is 44 px square there: its middle under the finger.
		field.style.transform = `translate(${x - box.left - field.offsetLeft - 22}px, ${y - box.top - field.offsetTop - 22}px)`;
	}

	/** The field goes back to following the cursor. */
	#endMenu(): void {
		this.#sink.field.removeAttribute("data-native-menu");
	}
}

/** `mods` as a mouse event's modifier fields. */
function modsOf(mods: Mods): { readonly shiftKey: boolean; readonly ctrlKey: boolean; readonly altKey: boolean } {
	return { shiftKey: mods.shift, ctrlKey: mods.ctrl, altKey: mods.alt };
}
