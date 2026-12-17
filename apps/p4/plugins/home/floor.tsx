// The first run's floor (`Floor`): Global's things as a grid of squares six or seven across under the apps, the slot
// of the thing being added at the end of the first row, beside the act; the last row filled out with empty squares, so
// the grid always ends on a whole row. It lights in stages: nothing but the slot while the
// app asks; then the three things the sentence names, 120 ms apart; once a provider landed in the slot, every thing,
// ring by ring outward from it (110 ms a ring), a thing not in effect arriving muted; then all settled.

import type { ThingId } from "@earendil-works/p4/v1";
import type { CSSProperties, Ref } from "react";
import styles from "./floor.module.css";
import type { GlobalThing } from "./global-things.ts";
import { M } from "./motion.ts";
import { type ProviderArrival, ProviderSquare, SlotSquare, type SquareLight, ThingSquare } from "./thing-square.tsx";

/** How far the floor has lit (see the file's head). */
export type FloorStage = "asking" | "named" | "disclosed" | "settled";

/** What sits in the slot's place: the slot, or the provider that landed in it. */
export type FloorCenter =
	| { readonly kind: "slot"; readonly receiving: boolean }
	| {
			readonly kind: "provider";
			readonly thing: GlobalThing;
			readonly arrival: ProviderArrival;
	  };

/** What the floor takes (see `Floor`). */
export type FloorProps = {
	readonly things: readonly GlobalThing[];
	readonly center: FloorCenter;
	readonly stage: FloorStage;
	/** The things the sentence names, in its order. */
	readonly named: readonly ThingId[];
	readonly hot: ThingId | undefined;
	readonly onHot: (thing: ThingId | undefined) => void;
	/** The squares wearing the ring (what the act is about). */
	readonly active: ReadonlySet<ThingId>;
	readonly slotLabel: string;
	readonly slotRef?: Ref<HTMLLIElement>;
};

/** The floor's columns for `cells` squares (the slot among them): six or seven, whichever needs fewer empty ones. */
function columnsFor(cells: number): number {
	return fillers(cells, 7) < fillers(cells, 6) ? 7 : 6;
}

/** The empty squares that fill out the last row of `cells` squares `columns` across. */
function fillers(cells: number, columns: number): number {
	return (columns - (cells % columns)) % columns;
}

/** The floor (see the file's head). */
export function Floor({ things, center, stage, named, hot, onHot, active, slotLabel, slotRef }: FloorProps) {
	const columns = columnsFor(things.length + 1);
	// The slot ends the first row.
	const slotAt = columns - 1;
	const cells = [...things.slice(0, slotAt), undefined, ...things.slice(slotAt)];
	const empty = Array.from({ length: fillers(cells.length, columns) }, (_, index) => `empty-${index}`);
	return (
		<ol className={styles.floor} data-floor={stage} style={columnsStyle(columns)}>
			{cells.map((thing, index) => {
				if (thing === undefined)
					return center.kind === "slot" ? (
						<SlotSquare key="slot" label={slotLabel} receiving={center.receiving} slotRef={slotRef} />
					) : (
						<ProviderSquare
							active={active.has(center.thing.thing)}
							arrival={center.arrival}
							key="slot"
							thing={center.thing}
						/>
					);
				const order = named.indexOf(thing.thing);
				const isNamed = order >= 0 && stage === "named";
				return (
					<ThingSquare
						active={active.has(thing.thing)}
						hot={hot === thing.thing}
						key={thing.thing}
						light={lightOf(stage, order, ring(index, columns))}
						onHot={isNamed ? (on) => onHot(on ? thing.thing : undefined) : undefined}
						thing={thing}
					/>
				);
			})}
			{empty.map((key) => (
				// Nothing to point at or light: the grid's shape only.
				<li aria-hidden="true" className={styles.empty} data-floor-empty="" key={key} />
			))}
		</ol>
	);
}

/** The floor's columns as its `--columns`. */
function columnsStyle(columns: number): CSSProperties & { readonly "--columns": number } {
	return { "--columns": columns };
}

/**
 * A square's ring around the slot (the last of the first of rows `columns` wide): how many steps away it is on the
 * grid, diagonals counting one.
 */
function ring(index: number, columns: number): number {
	const across = Math.abs((index % columns) - (columns - 1));
	return Math.max(across, Math.floor(index / columns));
}

/** How the floor's rings take to light, from the first to the last one settled, in milliseconds, for `count` squares. */
export function disclosureLength(count: number): number {
	const columns = columnsFor(count);
	let rings = 0;
	for (let index = 0; index < count; index++) rings = Math.max(rings, ring(index, columns));
	return rings * M.ringStep + M.ringSettle;
}

/** A square's light at `stage`: `order`, its place among the named (-1: not named), and its ring. */
function lightOf(stage: FloorStage, order: number, at: number): SquareLight {
	switch (stage) {
		case "asking":
			return DIM;
		case "named":
			return order < 0 ? DIM : { kind: "arriving", delay: order * 120, duration: M.named };
		case "disclosed":
			return order >= 0
				? { kind: "arriving", delay: order * 120, duration: M.named }
				: { kind: "arriving", delay: at * M.ringStep, duration: M.ringSettle };
		case "settled":
			return LIT;
	}
}

const DIM: SquareLight = { kind: "dim" };
const LIT: SquareLight = { kind: "lit" };
