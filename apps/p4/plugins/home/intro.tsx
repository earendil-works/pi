// The Pi Roam intro (`RoamIntro`): what a new Pi's first start opens with, before the first-use flow. It plays the
// drawing of `intro-blocks.ts` on a canvas the width of the page's column (pi.dev's block logo built from the corners,
// then the Pi logo's lockup with "ROAM" for its lettering), holds the last frame a moment, then fades out, drifting up
// and shrinking a little, while the first-use screen fades in below (`home.module.css`'s entrance); a click or a key
// starts the fade at once, and with reduced motion the last frame shows alone and only fades. Its colors are the
// page's: its text, and the brand's logo tokens (the Pi symbol's, the wordmark's), read from the canvas's style, so it
// follows the theme.

import { useEffect, useRef, useState } from "react";
import styles from "./intro.module.css";
import {
	BOARD_H,
	BOARD_W,
	CELLS_PER_UNIT,
	type Frame,
	finalFrame,
	introSteps,
	lockup,
	type Palette,
	paintCells,
	ROAM_LETTERS,
} from "./intro-blocks.ts";

/** How long the last frame stays before the intro fades, and how long the fade takes (`intro.module.css`). */
const HOLD_MS = 600;
const FADE_MS = 520;

/** The intro; `onDone` once it ended (played, skipped, or shown still). */
export function RoamIntro({ onDone }: { readonly onDone: () => void }) {
	const canvas = useRef<HTMLCanvasElement>(null);
	const done = useRef(onDone);
	done.current = onDone;
	const [leaving, setLeaving] = useState(false);
	useEffect(() => {
		const element = canvas.current;
		const ctx = element?.getContext("2d");
		if (element === null || ctx === null || ctx === undefined) {
			done.current();
			return;
		}
		let timer: ReturnType<typeof setTimeout> | undefined;
		let ended = false;
		// The fade, then the end: the first-use screen mounts as the intro is gone.
		const end = () => {
			if (ended) return;
			ended = true;
			clearTimeout(timer);
			setLeaving(true);
			timer = setTimeout(() => done.current(), FADE_MS);
		};
		const skip = (event: Event) => {
			event.preventDefault();
			end();
		};
		addEventListener("keydown", skip);
		element.addEventListener("pointerdown", skip);
		const paint = framePainter(element, ctx);
		if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
			paint(finalFrame());
			timer = setTimeout(end, HOLD_MS);
		} else {
			const steps = introSteps();
			const next = (index: number) => {
				const step = steps[index];
				if (step === undefined) {
					timer = setTimeout(end, HOLD_MS);
					return;
				}
				paint(step.frame);
				timer = setTimeout(() => next(index + 1), step.ms);
			};
			next(0);
		}
		return () => {
			clearTimeout(timer);
			removeEventListener("keydown", skip);
			element.removeEventListener("pointerdown", skip);
		};
	}, []);
	return (
		<div className={styles.intro} data-home-intro="" data-leaving={leaving ? "" : undefined}>
			<canvas aria-label="Pi Roam" className={styles.canvas} ref={canvas} role="img" />
		</div>
	);
}

/** Paints frames on `element` at its size on screen, sharp on any pixel density, in the page's colors. */
function framePainter(element: HTMLCanvasElement, ctx: CanvasRenderingContext2D) {
	const letters = ROAM_LETTERS.map((d) => new Path2D(d));
	const { x, baseline } = lockup();
	return (frame: Frame) => {
		const style = getComputedStyle(element);
		const token = (name: string) => style.getPropertyValue(name).trim();
		const palette: Palette = {
			ink: style.color,
			blue: token("--semantic-color-logo-symbol-1"),
			coral: token("--semantic-color-logo-symbol-2"),
			yellow: token("--semantic-color-logo-symbol-3"),
			wordmark: token("--semantic-color-logo-wordmark"),
		};
		const ratio = devicePixelRatio || 1;
		element.width = Math.max(1, Math.round(element.clientWidth * ratio));
		element.height = Math.max(1, Math.round((element.width * BOARD_H) / BOARD_W));
		const cell = element.width / BOARD_W;
		paintCells(ctx, frame.cells, element.width, element.height, palette);
		if (frame.letters === 0) return;
		ctx.save();
		ctx.translate(x * cell, baseline * cell);
		ctx.scale(cell * CELLS_PER_UNIT, cell * CELLS_PER_UNIT);
		ctx.fillStyle = palette.wordmark;
		for (const letter of letters.slice(0, frame.letters)) ctx.fill(letter);
		ctx.restore();
	};
}
