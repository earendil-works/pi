// The sign of a working agent (`WorkingMark` of contract.web.ts): the Pi mark's pieces building a turning cube while its
// agent works (`lego-cube.ts`), the cube still, assembled and grey at rest. Its look: working-mark.module.css.

import { useLayoutEffect, useRef } from "react";
import type { WorkingMarkProps } from "../contract.web.ts";
import { drawCube } from "./lego-cube.ts";
import styles from "./working-mark.module.css";

/** The cube: see the file's head (the component behind `WorkingMark`'s token). */
export function WorkingMarkView({ working, className }: WorkingMarkProps) {
	const canvas = useRef<HTMLCanvasElement>(null);
	useLayoutEffect(() => {
		const element = canvas.current;
		if (element === null) return undefined;
		return working && !matchMedia("(prefers-reduced-motion: reduce)").matches
			? play(element)
			: still(element, working);
	}, [working]);
	return (
		<canvas
			ref={canvas}
			aria-hidden
			className={className === undefined ? styles.mark : `${styles.mark} ${className}`}
			data-working={working ? "" : undefined}
		/>
	);
}

/** The canvases turning now: one animation frame draws them all, so every mark on the page shows the same moment. */
const playing = new Set<HTMLCanvasElement>();
let frame = 0;

/** Turns `element`'s cube until the returned stop. */
function play(element: HTMLCanvasElement): () => void {
	playing.add(element);
	if (frame === 0) frame = requestAnimationFrame(tick);
	return () => {
		playing.delete(element);
		if (playing.size > 0 || frame === 0) return;
		cancelAnimationFrame(frame);
		frame = 0;
	};
}

function tick(now: number): void {
	for (const element of playing) {
		const context = sized(element);
		if (context !== undefined) drawCube(context, element.clientWidth, { kind: "moving", time: now });
	}
	frame = requestAnimationFrame(tick);
}

/**
 * Draws `element`'s cube still and assembled: in the brand's colours while `working` (reduced motion), else in the
 * canvas's `color` (the icons' secondary grey). Again when its size or the colour scheme changes.
 */
function still(element: HTMLCanvasElement, working: boolean): () => void {
	const draw = () => {
		const context = sized(element);
		if (context === undefined) return;
		drawCube(context, element.clientWidth, {
			kind: "still",
			color: working ? undefined : rgbOf(getComputedStyle(element).color),
		});
	};
	draw();
	const observer = new ResizeObserver(draw);
	observer.observe(element);
	// The page's own scheme is an attribute of the root; with none, the system's.
	const scheme = matchMedia("(prefers-color-scheme: dark)");
	scheme.addEventListener("change", draw);
	const root = new MutationObserver(draw);
	root.observe(document.documentElement, { attributeFilter: ["data-color-scheme"] });
	return () => {
		observer.disconnect();
		root.disconnect();
		scheme.removeEventListener("change", draw);
	};
}

/** `element`'s 2D context, its backing store matching its CSS size at the device's pixels; none while it has no size. */
function sized(element: HTMLCanvasElement): CanvasRenderingContext2D | undefined {
	const size = element.clientWidth;
	if (size === 0) return undefined;
	const ratio = devicePixelRatio;
	const pixels = Math.round(size * ratio);
	if (element.width !== pixels || element.height !== pixels) {
		element.width = pixels;
		element.height = pixels;
	}
	const context = element.getContext("2d");
	context?.setTransform(ratio, 0, 0, ratio, 0, 0);
	return context ?? undefined;
}

/** A CSS colour as RGB, read off one painted pixel: computed colours may come in any colour space. */
function rgbOf(color: string): readonly [number, number, number] {
	const probe = new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true });
	if (probe === null) return [128, 128, 128];
	probe.fillStyle = color;
	probe.fillRect(0, 0, 1, 1);
	const [r, g, b] = probe.getImageData(0, 0, 1, 1).data;
	return [r!, g!, b!];
}
