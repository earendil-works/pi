// The first run's floor (`Floor`): Global's things as a grid of squares six or seven across under the apps, the slot
// of the thing being added at the end of the first row, beside the act, Session defaults right under it; the last row
// filled out with empty squares, so the grid always ends on a whole row (`layout`). It lights in stages: nothing but
// the slot while the app asks; then the three things the sentence names, 120 ms apart; once a provider landed in the
// slot, every thing, ring by ring outward from it (110 ms a ring), a thing not in effect arriving muted; then all
// settled.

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
	/** The landed provider pressed, and what that does in words (none: it does nothing). */
	readonly provider?: { readonly onOpen: () => void; readonly label: string };
};

/** One cell of the floor: a thing's square, the slot (or the provider in it), or an empty square. */
type Cell =
	| { readonly kind: "thing"; readonly thing: GlobalThing }
	| { readonly kind: "slot" }
	| { readonly kind: "empty"; readonly key: string };

/** The floor's cells and their columns (see `layout`). */
type Layout = { readonly columns: number; readonly cells: readonly Cell[] };

/**
 * The floor's cells: six or seven across, whichever needs fewer empty squares to end on a whole row (at least two rows
 * where Session defaults is among them); the slot ends the first row, Session defaults the second, right under it (so
 * the link from it to the act drops straight down); the empty squares open the last row; the other things in their
 * order around them.
 */
function layout(things: readonly GlobalThing[]): Layout {
	const defaults = things.find((thing) => thing.defaults);
	const count = things.length + 1;
	const minRows = defaults === undefined ? 1 : 2;
	const shape = (columns: number) => {
		const rows = Math.max(minRows, Math.ceil(count / columns));
		return { columns, rows, empty: rows * columns - count };
	};
	const six = shape(6);
	const seven = shape(7);
	const { columns, rows, empty } = seven.empty < six.empty ? seven : six;
	const cells: (Cell | undefined)[] = Array.from({ length: rows * columns }, () => undefined);
	cells[columns - 1] = SLOT;
	if (defaults !== undefined) cells[2 * columns - 1] = { kind: "thing", thing: defaults };
	const last = (rows - 1) * columns;
	for (let index = 0; index < empty; index++) cells[last + index] = { kind: "empty", key: `empty-${index}` };
	const rest = things.filter((thing) => thing !== defaults);
	let next = 0;
	// The cells left open are as many as the other things: each takes the next.
	return {
		columns,
		cells: cells.map((cell) => cell ?? { kind: "thing", thing: rest[next++] as GlobalThing }),
	};
}

const SLOT: Cell = { kind: "slot" };

/** The floor (see the file's head). */
export function Floor({ things, center, stage, named, hot, onHot, active, slotLabel, slotRef, provider }: FloorProps) {
	const { columns, cells } = layout(things);
	return (
		<ol className={styles.floor} data-floor={stage} style={columnsStyle(columns)}>
			{cells.map((cell, index) => {
				if (cell.kind === "empty")
					// Nothing to point at or light: the grid's shape only.
					return <li aria-hidden="true" className={styles.empty} data-floor-empty="" key={cell.key} />;
				if (cell.kind === "slot")
					return center.kind === "provider" ? (
						<ProviderSquare
							active={active.has(center.thing.thing)}
							arrival={center.arrival}
							// A provider landing over another is a square of its own: its arrival plays.
							key={center.thing.thing}
							onOpen={provider?.onOpen}
							pressLabel={provider?.label}
							thing={center.thing}
						/>
					) : (
						<SlotSquare key="slot" label={slotLabel} receiving={center.receiving} slotRef={slotRef} />
					);
				const { thing } = cell;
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

/** How the floor's rings take to light, from the first to the last one settled, in milliseconds, for `things`. */
export function disclosureLength(things: readonly GlobalThing[]): number {
	const { columns, cells } = layout(things);
	let rings = 0;
	for (let index = 0; index < cells.length; index++) rings = Math.max(rings, ring(index, columns));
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
