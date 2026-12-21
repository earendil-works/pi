// The first run's moves that cross the page (`flyMark` to its `landingBox`, `appear`, `growFrom`), each on a copy fixed
// over the page so nothing in the layout moves for it. The flight: a provider's mark from its card into the slot as one
// continuous move, setting off where the mark is on screen now, else from the middle of where the choice is
// (`flightStart`; never the page's corner, where a mark gone from the page has its empty box) (x and y on one
// ease-in-out, an arc lifting and setting it down on two sine halves, its size easing from the card's to the slot's),
// its length following the distance. Opening an app: the page grows out of the tile (a surface clipped to the tile, the
// clip widening to the whole view) while Home fades.

import type { KindName } from "@earendil-works/pi-roam/v1";
import styles from "./flight.module.css";
import { EASE_IN_OUT, EASE_OUT, fadeOut, M, reducedMotion, sink } from "./motion.ts";
import { type MarkShape, markShapeOf } from "./provider-mark.tsx";
import type { SquareSize } from "./thing-square.tsx";

/** A box on the screen, in CSS pixels. */
export type Box = { readonly left: number; readonly top: number; readonly width: number; readonly height: number };

/** `element`'s box on the screen. */
export function boxOf(element: Element): Box {
	const { left, top, width, height } = element.getBoundingClientRect();
	return { left, top, width, height };
}

/**
 * Whether `element` is drawn on screen now: in the page, shown (a box of its own, not hidden), and inside the window
 * (none of these holds for a mark whose card was redrawn, folded away or scrolled out).
 */
export function onScreen(element: Element | null): element is HTMLElement {
	if (element === null || !element.isConnected || getComputedStyle(element).visibility === "hidden") return false;
	const box = element.getBoundingClientRect();
	return (
		box.width > 0 &&
		box.height > 0 &&
		box.right > 0 &&
		box.bottom > 0 &&
		box.left < innerWidth &&
		box.top < innerHeight
	);
}

/**
 * Where a mark's flight sets off: the first of `marks` on screen, else the middle of `area` (where the choice is) at
 * the size `size` (the landed mark's), else `to` itself (no move at all) — never a box a mark gone from the page has.
 */
export function flightStart(marks: readonly (Element | null)[], area: Element | null, size: Box): Box {
	const mark = marks.find(onScreen);
	if (mark !== undefined) return boxOf(mark);
	if (area === null || !onScreen(area)) return size;
	const box = area.getBoundingClientRect();
	return {
		left: box.left + box.width / 2 - size.width / 2,
		top: box.top + box.height / 2 - size.height / 2,
		width: size.width,
		height: size.height,
	};
}

/** The element `element` scrolls in (the page's own scroller where none of its ancestors scrolls). */
export function scrollerOf(element: Element): Element {
	for (let at = element.parentElement; at !== null; at = at.parentElement) {
		const { overflowY } = getComputedStyle(at);
		if (overflowY === "auto" || overflowY === "scroll") return at;
	}
	return document.scrollingElement ?? document.documentElement;
}

/**
 * Where the mark of a provider thing of kind `kind` sits once landed in `slot`: centred, at its landed size in a square
 * of `size` (none: an unsized square's) (`flyMark`'s target).
 */
export function landingBox(slot: Element, kind: KindName, size?: SquareSize): Box {
	const at = slot.getBoundingClientRect();
	const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
	const landed = landedSize(markShapeOf(kind), size);
	const width = landed.width * rem;
	const height = landed.height * rem;
	return { left: at.left + at.width / 2 - width / 2, top: at.top + at.height / 2 - height / 2, width, height };
}

/** OpenRouter's mark's height for its width. */
const OPENROUTER_ASPECT = 730 / 1024;

/** A sized square's mark size, in rem, whichever the mark. */
const SIZED_MARK: Readonly<Record<SquareSize, number>> = { small: 1, medium: 1.375, large: 2 };

/**
 * How large a mark of shape `mark` is in its landed square of `size`, in rem (thing-square.module.css): a sized
 * square's one mark size, an unsized square's per mark.
 */
function landedSize(
	mark: MarkShape,
	size: SquareSize | undefined,
): { readonly width: number; readonly height: number } {
	const unsized = mark === "radius" ? 1.75 : mark === "openrouter" ? 2 : 1.375;
	const width = size === undefined ? unsized : SIZED_MARK[size];
	return { width, height: mark === "openrouter" ? width * OPENROUTER_ASPECT : width };
}

/** Travel's curve: speed rising and falling smoothly. */
const TRAVEL = "cubic-bezier(0.45, 0, 0.55, 1)";

/** The arc's halves: zero speed at both ends and at the top. */
const SINE = "cubic-bezier(0.37, 0, 0.63, 1)";

/**
 * Flies a copy of `source` (the mark on its card) to `to` from `from` (by default where the source is on screen, else
 * `to`: `flightStart`), hiding the source as it leaves; resolves with the copy at its place, which the caller removes
 * once the slot's own mark took it.
 */
export async function flyMark(
	source: HTMLElement,
	to: Box,
	from: Box = flightStart([source], null, to),
): Promise<HTMLElement> {
	const shell = shellAt(to);
	const fx = document.createElement("div");
	const fy = document.createElement("div");
	const fa = document.createElement("div");
	const fs = document.createElement("div");
	for (const layer of [fx, fy, fa, fs]) layer.className = styles.layer;
	fs.classList.add(styles.face);
	fs.append(source.cloneNode(true));
	fa.append(fs);
	fy.append(fa);
	fx.append(fy);
	shell.append(fx);
	document.body.append(shell);
	const dx = from.left + from.width / 2 - (to.left + to.width / 2);
	const dy = from.top + from.height / 2 - (to.top + to.height / 2);
	const distance = Math.hypot(dx, dy);
	const lift = Math.min(90, Math.max(24, distance * 0.18));
	// A short hop in a long time reads as sluggish: 520 ms for a short one, up to `M.flight` across a wide window.
	const duration = Math.round(Math.min(M.flight, Math.max(520, 360 + distance * 1.4)));
	const timing = { duration, easing: TRAVEL, fill: "both" } as const;
	source.style.visibility = "hidden";
	await Promise.all(
		[
			fx.animate([{ transform: `translateX(${dx}px)` }, { transform: "translateX(0)" }], timing),
			fy.animate([{ transform: `translateY(${dy}px)` }, { transform: "translateY(0)" }], timing),
			fa.animate(
				[
					{ transform: "translateY(0)", easing: SINE },
					{ transform: `translateY(${-lift}px)`, offset: 0.5, easing: SINE },
					{ transform: "translateY(0)" },
				],
				{ duration, fill: "both" },
			),
			fs.animate([{ transform: `scale(${from.width / to.width})` }, { transform: "scale(1)" }], timing),
		].map((animation) => animation.finished.catch(() => undefined)),
	);
	return shell;
}

/**
 * A copy of `glyph` whose cells keep the colours they have now (the tile's styles, which colour them, don't reach a
 * copy outside it).
 */
function paintedCopy(glyph: Element): Node {
	// SAFETY: a deep clone of an element is an element of the same type.
	const copy = glyph.cloneNode(true) as HTMLElement;
	const cells = glyph.querySelectorAll("i");
	copy.querySelectorAll("i").forEach((cell, index) => {
		const original = cells[index];
		if (original !== undefined) cell.style.background = getComputedStyle(original).backgroundColor;
	});
	return copy;
}

/** A copy's box fixed over the page at `box`, above everything, taking no pointer. */
function shellAt(box: Box): HTMLElement {
	const shell = document.createElement("div");
	shell.className = styles.flight;
	Object.assign(shell.style, {
		left: `${box.left}px`,
		top: `${box.top}px`,
		width: `${box.width}px`,
		height: `${box.height}px`,
	});
	return shell;
}

/**
 * How an app opens: the first run's calm grow (its first opening, a rare moment), or the returning Home's quick one (an
 * opening a person makes every day: fast out, so the app is there in a quarter second).
 */
export type Opening = "calm" | "quick";

/** Each opening's grow, the icon's fade inside it, and the surface's fade once the app is drawn under it. */
const OPENINGS: Readonly<
	Record<Opening, { readonly grow: number; readonly easing: string; readonly glyph: number; readonly fade: number }>
> = {
	calm: { grow: M.grow, easing: EASE_IN_OUT, glyph: 300, fade: 300 },
	quick: { grow: M.growQuick, easing: EASE_OUT, glyph: 150, fade: 200 },
};

/**
 * The page growing out of `tile` over `view` (the app's area): a surface clipped to the tile, its lit icon copied in
 * place and fading, the clip widening to the whole view while `home` fades, as `opening` times it. Resolves once grown,
 * with the surface; `fade` then sinks it away (once the app is drawn under it). Aborting takes the surface away and
 * restores Home.
 */
export async function growFrom(
	tile: Element,
	view: Box,
	home: Element,
	opening: Opening,
	signal?: AbortSignal,
): Promise<{ readonly fade: () => void }> {
	const timing = OPENINGS[opening];
	const from = tile.getBoundingClientRect();
	const surface = document.createElement("div");
	surface.className = styles.grow;
	Object.assign(surface.style, {
		left: `${view.left}px`,
		top: `${view.top}px`,
		width: `${view.width}px`,
		height: `${view.height}px`,
	});
	const glyph = tile.querySelector("[data-glyph]");
	if (glyph !== null) {
		const at = glyph.getBoundingClientRect();
		const copy = document.createElement("div");
		copy.className = styles.growGlyph;
		Object.assign(copy.style, { left: `${at.left - view.left}px`, top: `${at.top - view.top}px` });
		copy.append(paintedCopy(glyph));
		surface.append(copy);
		if (!reducedMotion())
			copy.animate([{ opacity: 1 }, { opacity: 0 }], {
				duration: timing.glyph,
				delay: timing.grow - timing.glyph - 50,
				fill: "forwards",
			});
	}
	document.body.append(surface);
	signal?.addEventListener(
		"abort",
		() => {
			for (const animation of surface.getAnimations({ subtree: true })) animation.cancel();
			surface.remove();
		},
		{ once: true },
	);
	const fade = () => void sink(surface, timing.fade).then(() => surface.remove());
	if (reducedMotion()) return { fade };
	void fadeOut(home, Math.min(M.homeOut, timing.grow), signal);
	// Clipped to the tile's own corners (its radius token), so the surface starts as the tile.
	const corner = getComputedStyle(tile).borderTopLeftRadius;
	const inset = `inset(${from.top - view.top}px ${view.left + view.width - from.right}px ${view.top + view.height - from.bottom}px ${from.left - view.left}px round ${corner})`;
	await surface
		.animate([{ clipPath: inset }, { clipPath: "inset(0px 0px 0px 0px round 0px)" }], {
			duration: M.grow,
			easing: EASE_IN_OUT,
			fill: "both",
		})
		.finished.catch(() => undefined);
	return { fade };
}
