// The first run's lines (`MapWires`, `LinkWire`), drawn behind the parts they join. In the map: the ask, a dashed
// primary blue line from the asking app's tile down into the slot, revealed from the tile (a solid mask drawn along
// it); and the live wire once a provider landed, the logo's colours from the provider (coral) to the app (blue), drawn
// from the provider to the app. Beside the map (a desktop's): the link from the thing the act is about to the act's
// head, dashed primary blue for the slot, solid blue (drawn in) for a thing. Each line is set from where its ends are;
// it follows them as the layout changes (a resize, the caption's lines), without drawing in again, and is set again
// once the parts it joins finished arriving (a line set while they still rise, as after a skipped intro, would end
// where they were).

import { type RefObject, useId, useLayoutEffect, useRef } from "react";
import { EASE_OUT, M, reducedMotion } from "./motion.ts";
import styles from "./wires.module.css";

/** The corner radius of every line's turns, in CSS pixels. */
const TURN = 6;

/** What the map's lines join: the app asking (`ask`), the apps wired to the landed provider (`live`). */
export type MapWiresProps = {
	readonly mapRef: RefObject<HTMLElement | null>;
	/** The asking app's tile key (`data-app-tile`): its dashed line into the slot. */
	readonly ask: string | undefined;
	/** The apps wired to the provider, each its live wire. */
	readonly live: readonly string[];
};

/** The map's lines (see the file's head). */
export function MapWires({ mapRef, ask, live }: MapWiresProps) {
	const id = useId();
	const askPath = useRef<SVGPathElement>(null);
	const reveal = useRef<SVGPathElement>(null);
	const drawn = useRef<string | undefined>(undefined);
	useLayoutEffect(() => {
		const map = mapRef.current;
		if (map === null) return;
		const place = () => {
			const d = ask === undefined ? "" : (busPath(map, ask)?.d ?? "");
			askPath.current?.setAttribute("d", d);
			reveal.current?.setAttribute("d", d);
		};
		place();
		const settled = afterArrivals(map, place);
		const was = drawn.current;
		drawn.current = ask;
		if (ask !== undefined && ask !== was && reveal.current !== null) drawIn(reveal.current, M.askLine, 1);
		const observer = new ResizeObserver(place);
		observer.observe(map);
		return () => {
			settled();
			observer.disconnect();
		};
	}, [mapRef, ask]);
	return (
		<svg aria-hidden="true" className={styles.wires} data-map-wires="">
			<defs>
				<mask height="4000" id={`${id}mask`} maskUnits="userSpaceOnUse" width="4000" x="-100" y="-100">
					<path className={styles.reveal} ref={reveal} />
				</mask>
			</defs>
			<path className={styles.ask} data-wire="ask" mask={`url(#${id}mask)`} ref={askPath} />
			{live.map((app) => (
				<LiveWire app={app} key={app} mapRef={mapRef} />
			))}
		</svg>
	);
}

/** The live wire to `app`: the logo's colours from the provider to the app, drawn from the provider once. */
function LiveWire({ mapRef, app }: { readonly mapRef: RefObject<HTMLElement | null>; readonly app: string }) {
	const id = useId();
	const path = useRef<SVGPathElement>(null);
	const paint = useRef<SVGLinearGradientElement>(null);
	useLayoutEffect(() => {
		const map = mapRef.current;
		const line = path.current;
		const gradient = paint.current;
		if (map === null || line === null || gradient === null) return;
		const place = () => {
			const bus = busPath(map, app);
			line.setAttribute("d", bus?.d ?? "");
			if (bus === null) return;
			// Coral at the provider, blue at the app.
			gradient.setAttribute("x1", String(bus.x1));
			gradient.setAttribute("y1", String(bus.y1));
			gradient.setAttribute("x2", String(bus.x2));
			gradient.setAttribute("y2", String(bus.y2));
		};
		place();
		const settled = afterArrivals(map, place);
		drawIn(line, M.wire, -1);
		const observer = new ResizeObserver(place);
		observer.observe(map);
		return () => {
			settled();
			observer.disconnect();
		};
	}, [mapRef, app]);
	return (
		<>
			<linearGradient gradientUnits="userSpaceOnUse" id={`${id}paint`} ref={paint}>
				<stop className={styles.coral} offset="0" />
				<stop className={styles.yellow} offset="0.5" />
				<stop className={styles.blue} offset="1" />
			</linearGradient>
			<path className={styles.live} data-wire={`live-${app}`} ref={path} stroke={`url(#${id}paint)`} />
		</>
	);
}

/**
 * Calls `place` once the arrivals running in `root` now (a rise, a move: a transform a measure reads, unseen by a
 * `ResizeObserver`) have ended or were cancelled; nothing when none runs. Returns what stops it.
 */
function afterArrivals(root: Element, place: () => void): () => void {
	const running = root
		.getAnimations({ subtree: true })
		.filter((animation) => Number.isFinite(Number(animation.effect?.getComputedTiming().endTime)));
	if (running.length === 0) return () => undefined;
	let live = true;
	void Promise.allSettled(running.map((animation) => animation.finished)).then(() => {
		if (live) place();
	});
	return () => {
		live = false;
	};
}

/**
 * Draws `path` in over `duration` through its dash: from its start (`from` 1: the offset runs from the length to 0) or
 * from its end (`from` -1); at once with reduced motion.
 */
function drawIn(path: SVGPathElement, duration: number, from: 1 | -1): void {
	if (reducedMotion()) return;
	const length = path.getTotalLength();
	path.style.strokeDasharray = `${length}`;
	const animation = path.animate([{ strokeDashoffset: from * length }, { strokeDashoffset: 0 }], {
		duration,
		easing: EASE_OUT,
		fill: "both",
	});
	void animation.finished.then(
		() => {
			path.style.strokeDasharray = "";
			animation.cancel();
		},
		() => undefined,
	);
}

/** A line between the slot (or the provider in its place) and an app's tile, in the map's coordinates. */
type Bus = { readonly d: string; readonly x1: number; readonly y1: number; readonly x2: number; readonly y2: number };

/**
 * The line from app `to`'s tile bottom down to half way, across, and down into the slot's top (`x1`/`y1` at the slot,
 * `x2`/`y2` at the tile); `null` while either end is missing. With tiles under it (the apps wrap two across), it leaves
 * into the gap below its tile, runs down the gutter beside it past the tiles, and on into the slot, crossing none.
 */
function busPath(map: HTMLElement, to: string): Bus | null {
	const slot = map.querySelector("[data-slot], [data-provider-square]");
	const tile = map.querySelector(`[data-app-tile="${CSS.escape(to)}"]`);
	if (slot === null || tile === null) return null;
	const s = map.getBoundingClientRect();
	const a = slot.getBoundingClientRect();
	const b = tile.getBoundingClientRect();
	const x1 = a.left + a.width / 2 - s.left;
	const y1 = a.top - s.top;
	const x2 = b.left + b.width / 2 - s.left;
	const y2 = b.bottom - s.top;
	const ends = { x1, y1, x2, y2 };
	const grid = tile.closest("[data-home-tiles]");
	const tiles = grid?.getBoundingClientRect();
	if (grid !== null && tiles !== undefined && tiles.bottom - b.bottom > 1) {
		const gaps = getComputedStyle(grid);
		const gapY = Math.round(y2 + (Number.parseFloat(gaps.rowGap) || 0) / 2);
		const gutter = Math.round(b.right - s.left + (Number.parseFloat(gaps.columnGap) || 0) / 2);
		const past = tiles.bottom - s.top;
		const below = Math.round(past + (y1 - past) / 2);
		const down: readonly [Point, ...Point[]] = [
			[x2, y2],
			[x2, gapY],
			[gutter, gapY],
		];
		if (Math.abs(gutter - x1) < 2 * TURN) return { d: rounded([...down, [gutter, y1]]), ...ends };
		return { d: rounded([...down, [gutter, below], [x1, below], [x1, y1]]), ...ends };
	}
	if (Math.abs(x2 - x1) < 2 * TURN) return { d: `M${x2},${y2} V${y1}`, ...ends };
	const mid = Math.round(y2 + (y1 - y2) / 2);
	return {
		d: rounded([
			[x2, y2],
			[x2, mid],
			[x1, mid],
			[x1, y1],
		]),
		...ends,
	};
}

/** A point of a line, `[x, y]`. */
type Point = readonly [number, number];

/**
 * The path through `points`, each leg straight across or down, each turn rounded (`TURN`, less where a leg is too
 * short for it).
 */
function rounded([start, ...rest]: readonly [Point, ...Point[]]): string {
	let d = `M${start[0]},${start[1]}`;
	let from = start;
	for (const [index, corner] of rest.entries()) {
		const next = rest[index + 1];
		if (next === undefined) {
			d += ` ${leg(from, corner)}`;
			break;
		}
		const r = Math.min(TURN, distance(from, corner) / 2, distance(corner, next) / 2);
		const into = toward(corner, from, r);
		const out = toward(corner, next, r);
		d += ` ${leg(from, into)} Q${corner[0]},${corner[1]} ${out[0]},${out[1]}`;
		from = out;
	}
	return d;
}

/** The straight leg from `from` to `to`: `H` across, `V` down or up. */
function leg(from: Point, to: Point): string {
	return from[1] === to[1] ? `H${to[0]}` : `V${to[1]}`;
}

/** How far apart two points on one leg are. */
function distance(a: Point, b: Point): number {
	return Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]);
}

/** The point `r` from `corner` toward `other`, on their leg. */
function toward(corner: Point, other: Point, r: number): Point {
	return [corner[0] + Math.sign(other[0] - corner[0]) * r, corner[1] + Math.sign(other[1] - corner[1]) * r];
}

/** What the link joins: the square (`[data-thing-id]` or the slot) and how it looks; none: no link. */
export type Link = { readonly kind: "slot" } | { readonly kind: "thing"; readonly thing: string };

/** What the link takes (see `LinkWire`). */
export type LinkWireProps = {
	readonly stageRef: RefObject<HTMLElement | null>;
	readonly link: Link | undefined;
	/** Set when the act it ends at changed (a new one draws the link anew, once the map moved beside it). */
	readonly act: string | undefined;
};

/** The link from a square to the act's head (see the file's head). */
export function LinkWire({ stageRef, link, act }: LinkWireProps) {
	const path = useRef<SVGPathElement>(null);
	const target = link === undefined ? undefined : link.kind === "slot" ? "slot" : link.thing;
	useLayoutEffect(() => {
		const stage = stageRef.current;
		const line = path.current;
		if (stage === null || line === null) return;
		line.setAttribute("d", "");
		if (target === undefined || act === undefined) return;
		const place = () => line.setAttribute("d", linkPath(stage, target) ?? "");
		// It waits for the map to finish its move beside the act.
		let settled: () => void = () => undefined;
		const timer = setTimeout(
			() => {
				place();
				settled = afterArrivals(stage, place);
				if (!reducedMotion()) drawLink(line, target !== "slot");
				observer.observe(stage);
			},
			reducedMotion() ? 20 : M.relayout + 40,
		);
		const observer = new ResizeObserver(place);
		return () => {
			clearTimeout(timer);
			settled();
			observer.disconnect();
		};
	}, [stageRef, target, act]);
	return (
		<svg aria-hidden="true" className={styles.wires} data-link-wire="">
			<path className={styles.link} data-kind={link?.kind} ref={path} />
		</svg>
	);
}

/** The link fades in; a thing's (solid) also draws in from the square. */
function drawLink(line: SVGPathElement, solid: boolean): void {
	line.animate([{ opacity: 0 }, { opacity: 1 }], { duration: M.link, easing: EASE_OUT });
	if (solid) drawIn(line, M.link, 1);
}

/**
 * The link's path in the stage's coordinates: from 4 px right of the square, across to half way between the map and
 * the act, up or down, and on to 6 px left of the act's mini square; `null` while an end is missing.
 */
function linkPath(stage: HTMLElement, target: string): string | null {
	const square = stage.querySelector(target === "slot" ? "[data-slot]" : `[data-thing-id="${target}"]`);
	const mini = stage.querySelector("[data-act-mini] > *");
	const map = stage.querySelector("[data-map]");
	const act = stage.querySelector("[data-act-panel]");
	if (square === null || mini === null || map === null || act === null) return null;
	const s = stage.getBoundingClientRect();
	const b = square.getBoundingClientRect();
	const head = mini.getBoundingClientRect();
	const x1 = b.right - s.left + 4;
	const y1 = b.top + b.height / 2 - s.top;
	const x2 = head.left - s.left - 6;
	const y2 = head.top + head.height / 2 - s.top;
	const xm = Math.round((map.getBoundingClientRect().right + act.getBoundingClientRect().left) / 2 - s.left);
	if (Math.abs(y2 - y1) < 2 * TURN) return `M${x1},${y1} H${x2}`;
	const down = y2 > y1 ? 1 : -1;
	return `M${x1},${y1} H${xm - TURN} Q${xm},${y1} ${xm},${y1 + down * TURN} V${y2 - down * TURN} Q${xm},${y2} ${xm + TURN},${y2} H${x2}`;
}
