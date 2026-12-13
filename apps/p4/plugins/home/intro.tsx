// The Pi Roam intro (`RoamIntro`): what a new Pi's first start opens with, before the first-use flow. It plays the
// drawing of `intro-blocks.ts` on a canvas the width of the page's column (pi.dev's block logo built from the corners,
// then "Pi Roam"), holds the last frame a moment, then fades out, drifting up and shrinking a little, while the
// first-use screen fades in below (`home.module.css`'s entrance); a click or a key starts the fade at once, and with
// reduced motion the last frame shows alone and only fades. The word is in the page's text color; "oam" is set in
// Marcellus, the typeface of Radius's wordmark (shipped beside this file, `fonts/`), read from the canvas's style.

import { useEffect, useRef, useState } from "react";
import styles from "./intro.module.css";
import {
	BOARD_H,
	BOARD_W,
	type Frame,
	finalFrame,
	introSteps,
	OAM,
	paintCells,
	RADIUS_SYMBOL,
	roamLayout,
	WORD_ROWS,
	WORD_TOP,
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
		const style = getComputedStyle(element);
		void document.fonts.load(`16px ${style.fontFamily}`).then(() => {
			if (ended) return;
			const painter = framePainter(element, ctx, style);
			const oamCells = painter.oamCells();
			if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
				painter.paint(finalFrame(oamCells));
				timer = setTimeout(end, HOLD_MS);
				return;
			}
			const steps = introSteps(oamCells);
			const next = (index: number) => {
				const step = steps[index];
				if (step === undefined) {
					timer = setTimeout(end, HOLD_MS);
					return;
				}
				painter.paint(step.frame);
				timer = setTimeout(() => next(index + 1), step.ms);
			};
			next(0);
		});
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

/** Paints frames on `element` at its size on screen, sharp on any pixel density. */
function framePainter(element: HTMLCanvasElement, ctx: CanvasRenderingContext2D, style: CSSStyleDeclaration) {
	const symbol = RADIUS_SYMBOL.map(({ fill, d }) => ({ fill, path: new Path2D(d) }));
	const size = () => {
		const ratio = devicePixelRatio || 1;
		const width = Math.max(1, Math.round(element.clientWidth * ratio));
		element.width = width;
		element.height = Math.max(1, Math.round((width * BOARD_H) / BOARD_W));
		return width / BOARD_W;
	};
	// "oam" is sized so a capital would be the word's four rows tall: its cap height measured once, at 100 px.
	ctx.font = `100px ${style.fontFamily}`;
	const capRatio = ctx.measureText("H").actualBoundingBoxAscent / 100 || 0.7;
	const font = (cell: number) => `${(WORD_ROWS * cell) / capRatio}px ${style.fontFamily}`;
	return {
		/** How many cells wide "oam" is. */
		oamCells: () => {
			const cell = size();
			ctx.font = font(cell);
			return ctx.measureText(OAM).width / cell;
		},
		paint: (frame: Frame) => {
			const cell = size();
			const ink = style.color;
			paintCells(ctx, frame.cells, element.width, element.height, ink);
			ctx.font = font(cell);
			const layout = roamLayout(ctx.measureText(OAM).width / cell);
			if (frame.r > 0) {
				ctx.save();
				ctx.globalAlpha = frame.r;
				ctx.translate(layout.rX * cell, WORD_TOP * cell);
				ctx.scale((WORD_ROWS * cell) / 560, (WORD_ROWS * cell) / 560);
				for (const { fill, path } of symbol) {
					ctx.fillStyle = fill;
					ctx.fill(path);
				}
				ctx.restore();
			}
			if (frame.letters > 0) {
				ctx.fillStyle = ink;
				ctx.textBaseline = "alphabetic";
				ctx.fillText(OAM.slice(0, frame.letters), layout.oamX * cell, (WORD_TOP + WORD_ROWS) * cell);
			}
		},
	};
}
