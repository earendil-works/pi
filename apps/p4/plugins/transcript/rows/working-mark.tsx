// The sign of a working agent (`WorkingMark` of contract.web.ts): the Pi mark's pieces building a tumbling cube while its
// agent works (`lego-cube.ts`), the cube still, assembled and grey at rest. Its look: working-mark.module.css.
//
// Light by design, for many marks on a phone: the page draws the cube's frames once (8 a second, a few ms when the page
// is next idle after the first mark mounts) into one small strip image that every mark shares (`--working-cube`); a
// mark is one element stepping that image's position by CSS. No script, canvas or layer per mark; the page wakes only
// at each step.

import { useLayoutEffect } from "react";
import type { WorkingMarkProps } from "../contract.web.ts";
import { CYCLE, drawStrip, FRAMES } from "./lego-cube.ts";
import styles from "./working-mark.module.css";

/** The cube: see the file's head (the component behind `WorkingMark`'s token). */
export function WorkingMarkView({ working, className }: WorkingMarkProps) {
	useLayoutEffect(drawOnce, []);
	return (
		<span
			aria-hidden
			className={className === undefined ? styles.mark : `${styles.mark} ${className}`}
			data-working={working ? "" : undefined}
		/>
	);
}

/** The mark's size in CSS px (`semantic.dimension.size.x-small`), the strip's frame. */
const SIZE = 16;

/** The strip's pixels per CSS px at most: a 3× phone gets 2×, a little soft at 16px, and less than half the memory. */
const MOST_SCALE = 2;

let drawn = false;

/** Draws the strip once per page, when the page is next idle (at most half a second on). */
function drawOnce(): void {
	if (drawn) return;
	drawn = true;
	// Safari has no idle callbacks: a task of its own, after this render's frame.
	if (typeof requestIdleCallback === "function") requestIdleCallback(draw, { timeout: 500 });
	else setTimeout(draw, 0);
}

/** Draws the strip and hands it and its timing to every mark through custom properties on the root. */
function draw(): void {
	const scale = Math.min(MOST_SCALE, Math.max(1, Math.ceil(devicePixelRatio)));
	const canvas = new OffscreenCanvas(SIZE * scale * (FRAMES + 2), SIZE * scale);
	const context = canvas.getContext("2d");
	if (context === null) return;
	drawStrip(context, SIZE, scale);
	const root = document.documentElement.style;
	root.setProperty("--working-cube-frames", String(FRAMES));
	root.setProperty("--working-cube-cycle", `${CYCLE}ms`);
	void canvas.convertToBlob().then((blob) => {
		root.setProperty("--working-cube", `url("${URL.createObjectURL(blob)}")`);
	});
}
