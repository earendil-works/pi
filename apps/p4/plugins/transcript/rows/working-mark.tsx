// The sign of a working agent (`WorkingMark` of contract.web.ts): the Pi mark's pieces building a tumbling cube while its
// agent works (`lego-cube.ts`), the cube still, assembled and grey at rest. Its look: working-mark.module.css.
//
// Light by design, for many marks on a phone:
// - The page draws the cube's frames once (6 a second, at 1×, a few ms when the page is next idle after the first mark
//   mounts) into one small strip image every mark shares (`--working-cube`, about 33 KB decoded).
// - A mark is one element showing a frame of it by its background position. No CSS animation: a running one makes
//   the browser recompute styles every display frame (60 a second), however few steps it has.
// - One page timer, 6 times a second, writes the frame into the working marks on screen only (an
//   IntersectionObserver keeps that set); none on screen, or the page hidden, and it stops.

import { useLayoutEffect, useRef } from "react";
import type { WorkingMarkProps } from "../contract.web.ts";
import { drawStrip, FRAME_MS, FRAMES } from "./lego-cube.ts";
import styles from "./working-mark.module.css";

/** The cube: see the file's head (the component behind `WorkingMark`'s token). */
export function WorkingMarkView({ working, className }: WorkingMarkProps) {
	const mark = useRef<HTMLSpanElement>(null);
	useLayoutEffect(drawOnce, []);
	useLayoutEffect(() => {
		const element = mark.current;
		// Reduced motion: the still colour frame its CSS shows.
		if (!working || element === null || matchMedia("(prefers-reduced-motion: reduce)").matches) return undefined;
		return play(element);
	}, [working]);
	return (
		<span
			ref={mark}
			aria-hidden
			className={className === undefined ? styles.mark : `${styles.mark} ${className}`}
			data-working={working ? "" : undefined}
		/>
	);
}

/** The mark's size in CSS px (`semantic.dimension.size.x-small`), the strip's frame at 1×. */
const SIZE = 16;

let drawn = false;

/** Draws the strip once per page, when the page is next idle (at most half a second on). */
function drawOnce(): void {
	if (drawn) return;
	drawn = true;
	// Safari has no idle callbacks: a task of its own, after this render's frame.
	if (typeof requestIdleCallback === "function") requestIdleCallback(draw, { timeout: 500 });
	else setTimeout(draw, 0);
}

/**
 * Draws the strip at 1× (the mark scales it up pixelated: blockier on a sharp screen, a fifth of the memory) and hands
 * it and its frame count to every mark through custom properties on the root.
 */
function draw(): void {
	const canvas = new OffscreenCanvas(SIZE * (FRAMES + 2), SIZE);
	const context = canvas.getContext("2d");
	if (context === null) return;
	drawStrip(context, SIZE, 1);
	const root = document.documentElement.style;
	root.setProperty("--working-cube-frames", String(FRAMES));
	void canvas.convertToBlob().then((blob) => {
		root.setProperty("--working-cube", `url("${URL.createObjectURL(blob)}")`);
	});
}

/** The working marks on screen: the ones the timer steps. */
const shown = new Set<HTMLElement>();
let observer: IntersectionObserver | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;
let watchingPage = false;

/** Steps `element`'s cube while it is on screen, until the returned stop. */
function play(element: HTMLElement): () => void {
	observer ??= new IntersectionObserver((entries) => {
		for (const entry of entries) {
			// An observer's targets are the marks, HTML elements.
			const target = entry.target as HTMLElement;
			if (entry.isIntersecting) {
				shown.add(target);
				showFrame(target, frameNow());
			} else shown.delete(target);
		}
		schedule();
	});
	if (!watchingPage) {
		watchingPage = true;
		document.addEventListener("visibilitychange", schedule);
	}
	observer.observe(element);
	return () => {
		observer?.unobserve(element);
		shown.delete(element);
		element.style.backgroundPositionX = "";
		schedule();
	};
}

/** Runs the timer while some working mark is on screen and the page shows, else stops it. */
function schedule(): void {
	const wanted = shown.size > 0 && document.visibilityState === "visible";
	if (wanted && timer === undefined) tick();
	if (!wanted && timer !== undefined) {
		clearTimeout(timer);
		timer = undefined;
	}
}

/** Shows the current frame in every mark on screen, then waits for the next frame's start (every mark in step). */
function tick(): void {
	const frame = frameNow();
	for (const element of shown) showFrame(element, frame);
	timer = setTimeout(tick, FRAME_MS - (performance.now() % FRAME_MS));
}

function frameNow(): number {
	return Math.floor(performance.now() / FRAME_MS) % FRAMES;
}

/** Shows moving frame `frame` in `element`: the strip is FRAMES + 2 frames wide, so p% of its slack is frame p% × (FRAMES + 1). */
function showFrame(element: HTMLElement, frame: number): void {
	element.style.backgroundPositionX = `${(frame / (FRAMES + 1)) * 100}%`;
}
