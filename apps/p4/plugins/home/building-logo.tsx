// The building logo (`BuildingLogo`, the `BuildingLogo` token's component): the Pi Roam lockup building itself, the
// intro's smooth assembly (`intro-blocks.ts`: every block glides), then staying, for the onboarding's first step. It
// plays once on mount, `pace` times as slow as Home's intro, and calls `onBuilt` once its last moment shows; given
// `built`, or with reduced motion, it shows the lockup at once (and calls `onBuilt` then). A canvas as wide as its box,
// the board's shape, sharp on any pixel density, in the page's colors (its text, the brand's logo tokens), repainted
// when its box or the color scheme changes.

import { useEffect, useRef } from "react";
import styles from "./building-logo.module.css";
import {
	BOARD_H,
	BOARD_W,
	CELLS_PER_UNIT,
	finalMoment,
	lockup,
	type Moment,
	momentAt,
	type Palette,
	paintBlocks,
	ROAM_LETTERS,
	smoothAssembly,
} from "./intro-blocks.ts";
import { reducedMotion } from "./motion.ts";

/**
 * What the building logo takes: whether it shows built from the start (read on mount), how many times as slow as
 * Home's intro it builds (1 when left out), and what runs once it is built.
 */
export type BuildingLogoProps = {
	readonly built: boolean;
	readonly pace?: number;
	readonly onBuilt: () => void;
};

/** The building logo (see the file's head). */
export function BuildingLogo({ built, pace = 1, onBuilt }: BuildingLogoProps) {
	const canvas = useRef<HTMLCanvasElement>(null);
	const done = useRef(onBuilt);
	done.current = onBuilt;
	// Read on mount: the logo plays once, and a later `built` or `pace` changes nothing.
	const start = useRef({ built, pace });
	// Told once: an effect run again (React's development double run) shows it built again, and says nothing more.
	const told = useRef(false);
	useEffect(() => {
		const finished = () => {
			if (told.current) return;
			told.current = true;
			done.current();
		};
		const element = canvas.current;
		const ctx = element?.getContext("2d");
		if (element === null || ctx === null || ctx === undefined) return;
		const paint = painter(element, ctx);
		let shown = finalMoment();
		const repaint = () => paint(shown);
		const resized = new ResizeObserver(repaint);
		resized.observe(element);
		const scheme = matchMedia("(prefers-color-scheme: dark)");
		scheme.addEventListener("change", repaint);
		let frame = 0;
		if (start.current.built || reducedMotion()) {
			repaint();
			finished();
		} else {
			const smooth = smoothAssembly();
			let from: number | undefined;
			const tick = (now: number) => {
				from ??= now;
				const moment = momentAt(smooth, (now - from) / start.current.pace);
				shown = moment ?? finalMoment();
				paint(shown);
				if (moment === undefined) finished();
				else frame = requestAnimationFrame(tick);
			};
			frame = requestAnimationFrame(tick);
		}
		return () => {
			cancelAnimationFrame(frame);
			resized.disconnect();
			scheme.removeEventListener("change", repaint);
		};
	}, []);
	return <canvas aria-label="Pi Roam" className={styles.logo} data-home-building-logo="" ref={canvas} role="img" />;
}

/** Paints moments on `element` at its width on screen (the board's shape), sharp on any pixel density. */
function painter(element: HTMLCanvasElement, ctx: CanvasRenderingContext2D) {
	const letters = ROAM_LETTERS.map((d) => new Path2D(d));
	const { x, baseline } = lockup();
	return (moment: Moment) => {
		const style = getComputedStyle(element);
		const token = (name: string) => style.getPropertyValue(name).trim();
		const palette: Palette = {
			ink: style.color,
			blue: token("--semantic-color-logo-symbol-1"),
			coral: token("--semantic-color-logo-symbol-2"),
			yellow: token("--semantic-color-logo-symbol-3"),
			calamine: token("--semantic-color-logo-symbol-4"),
		};
		const ratio = devicePixelRatio || 1;
		// Sized only when its box changed: setting a canvas's size clears it and costs a frame's work.
		const width = Math.max(1, Math.round(element.clientWidth * ratio));
		const height = Math.max(1, Math.round((width * BOARD_H) / BOARD_W));
		if (element.width !== width) element.width = width;
		if (element.height !== height) element.height = height;
		const cell = width / BOARD_W;
		ctx.clearRect(0, 0, width, height);
		paintBlocks(ctx, moment.blocks, { left: 0, top: 0, cell }, palette);
		if (moment.letters <= 0) return;
		ctx.save();
		ctx.translate(x * cell, baseline * cell);
		ctx.scale(cell * CELLS_PER_UNIT, cell * CELLS_PER_UNIT);
		ctx.fillStyle = token("--semantic-color-logo-wordmark");
		letters.forEach((letter, index) => {
			ctx.globalAlpha = Math.min(1, Math.max(0, moment.letters - index));
			if (ctx.globalAlpha > 0) ctx.fill(letter);
		});
		ctx.restore();
	};
}
