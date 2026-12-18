// The Pi Roam intro (`RoamIntro`): what a new Pi's first run opens with, played on Home itself. pi.dev's block logo
// assembles at the size and place it always had (`intro-blocks.ts`); once the symbol has its colors it glides and
// shrinks onto the hero's symbol cells (`hero.tsx`), where the hero's own symbol takes over, "ROAM" appears a letter at
// a time as the hero's own wordmark, and Home's entrance follows. Nothing fades out and nothing is drawn twice: the
// intro's last frame is the hero. A tap or a key (not Tab, not a shortcut) skips to the whole lockup. With reduced
// motion nothing travels: the symbol fades in where it lives, then the wordmark. It draws on a canvas over Home's area
// on the display's frames, in the page's colors (its text, the brand's logo tokens, which the falling pieces take too), and hands the hero over through
// the view's `data-intro-symbol` and `data-intro-letters` (`home.module.css` hides both until then).

import { type RefObject, useEffect, useRef } from "react";
import styles from "./intro.module.css";
import {
	assembly,
	BOARD_H,
	BOARD_W,
	type Cells,
	cellsAt,
	type Palette,
	paintCells,
	ROAM_LETTERS,
	SYMBOL_CELLS,
	SYMBOL_LEFT,
	SYMBOL_TOP,
	stageOf,
} from "./intro-blocks.ts";
import { EASE_OUT, easeInOut, M, reducedMotion } from "./motion.ts";

/** The intro over Home's `view` (the hero inside it); `onDone` once it ended (played, skipped, or no hero came). */
export function RoamIntro({
	view,
	onDone,
}: {
	readonly view: RefObject<HTMLElement | null>;
	readonly onDone: () => void;
}) {
	const canvas = useRef<HTMLCanvasElement>(null);
	const done = useRef(onDone);
	done.current = onDone;
	useEffect(() => {
		const element = canvas.current;
		const ctx = element?.getContext("2d");
		const root = view.current;
		if (element === null || ctx === null || ctx === undefined || root === null) {
			done.current();
			return;
		}
		const scene: Scene = { root, canvas: element, ctx };
		const plan = reducedMotion() ? stillPlan(scene) : fullPlan(scene);
		let start: number | undefined;
		let ended = false;
		let frame = requestAnimationFrame(tick);
		function tick(now: number) {
			start ??= now;
			if (plan.at(now - start)) frame = requestAnimationFrame(tick);
			else end();
		}
		function end() {
			if (ended) return;
			ended = true;
			cancelAnimationFrame(frame);
			plan.finish();
			done.current();
		}
		const skip = (event: Event) => {
			event.preventDefault();
			end();
		};
		const key = (event: KeyboardEvent) => {
			if (event.key === "Tab" || event.metaKey || event.ctrlKey || event.altKey) return;
			skip(event);
		};
		addEventListener("keydown", key);
		element.addEventListener("pointerdown", skip);
		return () => {
			cancelAnimationFrame(frame);
			removeEventListener("keydown", key);
			element.removeEventListener("pointerdown", skip);
			delete root.dataset.introSymbol;
			delete root.dataset.introLetters;
		};
	}, [view]);
	return <canvas aria-label="Pi Roam" className={styles.canvas} data-home-intro="" ref={canvas} role="img" />;
}

/** What the intro plays on: Home's view (the hero in it), the canvas over Home's area and its context. */
type Scene = {
	readonly root: HTMLElement;
	readonly canvas: HTMLCanvasElement;
	readonly ctx: CanvasRenderingContext2D;
};

/** One way to play the intro: `at(t)` draws it `t` ms in and answers whether it goes on; `finish()` ends it whole. */
type Plan = { readonly at: (t: number) => boolean; readonly finish: () => void };

/** How long the intro waits for the hero (the first run still loading) before it ends without landing. */
const HERO_WAIT = 4000;

/**
 * The intro in full: the assembly on today's stage, a beat on the colored symbol, its glide onto the hero's symbol
 * (the beat held while the hero is not drawn yet), then the letters, one every `M.introLetter`; it ends a letter's
 * time after the M, where Home's entrance starts.
 */
function fullPlan(scene: Scene): Plan {
	const { frames, colored } = assembly();
	const settleAt = colored + M.introBeat;
	const landAt = settleAt + M.introShrink;
	const endAt = landAt + ROAM_LETTERS.length * M.introLetter;
	const painter = canvasPainter(scene);
	let held = 0;
	return {
		at(clock) {
			const t = clock - held;
			if (t < settleAt) {
				painter.board(cellsAt(frames, t));
				return true;
			}
			const symbol = heroSymbol(scene.root);
			if (t < landAt) {
				if (symbol === null) {
					held = clock - settleAt;
					painter.board(SYMBOL_CELLS);
					return held < HERO_WAIT;
				}
				painter.settle(easeInOut((t - settleAt) / M.introShrink), symbol);
				return true;
			}
			painter.clear();
			reveal(scene.root, Math.min(ROAM_LETTERS.length, 1 + Math.floor((t - landAt) / M.introLetter)));
			return t < endAt;
		},
		finish() {
			painter.clear();
			reveal(scene.root, ROAM_LETTERS.length);
		},
	};
}

/**
 * The intro with reduced motion: once the hero is drawn, its symbol fades in where it lives, the wordmark a moment
 * later, and it ends `M.introStill` after the symbol started; nothing on the canvas.
 */
function stillPlan({ root }: Scene): Plan {
	let from: number | undefined;
	return {
		at(t) {
			if (from === undefined) {
				const symbol = heroSymbol(root);
				if (symbol === null) return t < HERO_WAIT;
				from = t;
				reveal(root, ROAM_LETTERS.length);
				const fade = [{ opacity: 0 }, { opacity: 1 }];
				symbol.animate(fade, { duration: M.introFade, easing: EASE_OUT, fill: "backwards" });
				root.querySelector("[data-home-hero] [data-wordmark]")?.animate(fade, {
					duration: M.introFade,
					delay: M.introFadeGap,
					easing: EASE_OUT,
					fill: "backwards",
				});
			}
			return t - from < M.introStill;
		},
		finish() {
			reveal(root, ROAM_LETTERS.length);
		},
	};
}

/** The hero's symbol in `root`, once the first run drew it. */
function heroSymbol(root: HTMLElement): Element | null {
	return root.querySelector("[data-home-hero] [data-symbol]");
}

/** Shows the hero's symbol and its first `letters` letters (`home.module.css`). */
function reveal(root: HTMLElement, letters: number): void {
	root.dataset.introSymbol = "";
	root.dataset.introLetters = String(letters);
}

/**
 * Paints the intro on the canvas at its size on screen, sharp on any pixel density, in the page's colors: the board on
 * today's stage (repainted only when its cells or the canvas change), the symbol on its way to the hero, or nothing.
 */
function canvasPainter({ canvas, ctx }: Scene) {
	let painted: { readonly cells: Cells; readonly width: number; readonly height: number } | undefined;
	// The backing store at the canvas's size in device pixels (resizing it clears it), and the canvas's place.
	const fit = () => {
		const rect = canvas.getBoundingClientRect();
		const ratio = devicePixelRatio || 1;
		const width = Math.max(1, Math.round(rect.width * ratio));
		const height = Math.max(1, Math.round(rect.height * ratio));
		if (canvas.width !== width) canvas.width = width;
		if (canvas.height !== height) canvas.height = height;
		// Device pixels from the canvas's corner, so a cell's edges round where the page rounds its boxes' (from the view's
		// origin, not the canvas's).
		const x = (left: number) => left * ratio - Math.round(rect.left * ratio);
		const y = (top: number) => top * ratio - Math.round(rect.top * ratio);
		return { rect, ratio, x, y };
	};
	const palette = (): Palette => {
		const style = getComputedStyle(canvas);
		const token = (name: string) => style.getPropertyValue(name).trim();
		return {
			ink: style.color,
			blue: token("--semantic-color-logo-symbol-1"),
			coral: token("--semantic-color-logo-symbol-2"),
			yellow: token("--semantic-color-logo-symbol-3"),
			calamine: token("--semantic-color-logo-symbol-4"),
		};
	};
	return {
		/** The board's `cells` on today's stage, clipped to the board as today's canvas was. */
		board(cells: Cells) {
			const { rect, ratio, x, y } = fit();
			if (painted?.cells === cells && painted.width === rect.width && painted.height === innerHeight) return;
			painted = { cells, width: rect.width, height: innerHeight };
			const stage = stageOf(rect.width, innerHeight);
			const left = x(rect.left + stage.left);
			const top = y(rect.top + stage.top);
			const cell = stage.cell * ratio;
			ctx.clearRect(0, 0, canvas.width, canvas.height);
			ctx.save();
			ctx.beginPath();
			ctx.rect(Math.round(left), Math.round(top), Math.round(BOARD_W * cell), Math.round(BOARD_H * cell));
			ctx.clip();
			paintCells(ctx, cells, { left, top, cell }, palette());
			ctx.restore();
		},
		/** The colored symbol `k` of the way (eased) from the stage onto the hero's `symbol`, shrinking as it goes. */
		settle(k: number, symbol: Element) {
			const { rect, ratio, x, y } = fit();
			painted = undefined;
			const stage = stageOf(rect.width, innerHeight);
			const from = {
				left: rect.left + stage.left + SYMBOL_LEFT * stage.cell,
				top: rect.top + stage.top + SYMBOL_TOP * stage.cell,
			};
			const to = symbol.getBoundingClientRect();
			const cell = lerp(stage.cell, to.width / 4, k);
			const left = x(lerp(from.left, to.left, k) - SYMBOL_LEFT * cell);
			const top = y(lerp(from.top, to.top, k) - SYMBOL_TOP * cell);
			ctx.clearRect(0, 0, canvas.width, canvas.height);
			paintCells(ctx, SYMBOL_CELLS, { left, top, cell: cell * ratio }, palette());
		},
		clear() {
			painted = undefined;
			ctx.clearRect(0, 0, canvas.width, canvas.height);
		},
	};
}

function lerp(from: number, to: number, k: number): number {
	return from + (to - from) * k;
}
