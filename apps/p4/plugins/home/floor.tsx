// The first run's floor (`Floor`): Global's things as a grid of squares six across under the apps, the slot of the
// thing being added at the end of the first row, beside the act. It lights in stages: nothing but the slot while the
// app asks; then the three things the sentence names, 120 ms apart; once a provider landed in the slot, every thing,
// ring by ring outward from it (110 ms a ring), a thing not in effect arriving muted; then all settled.

import type { ThingId } from "@earendil-works/p4/v1";
import type { Ref } from "react";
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
			/** Its provider type (`markTypeOf`). */
			readonly mark: string;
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

/** Where the slot sits among the squares: the end of the first row. */
const SLOT_AT = 5;

/** The floor's columns. */
const COLUMNS = 6;

/** The floor (see the file's head). */
export function Floor({ things, center, stage, named, hot, onHot, active, slotLabel, slotRef }: FloorProps) {
	const cells = [...things.slice(0, SLOT_AT), undefined, ...things.slice(SLOT_AT)];
	return (
		<ol className={styles.floor} data-floor={stage}>
			{cells.map((thing, index) => {
				if (thing === undefined)
					return center.kind === "slot" ? (
						<SlotSquare key="slot" label={slotLabel} receiving={center.receiving} slotRef={slotRef} />
					) : (
						<ProviderSquare
							active={active.has(center.thing.thing)}
							arrival={center.arrival}
							key="slot"
							mark={center.mark}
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
						light={lightOf(stage, order, ring(index))}
						onHot={isNamed ? (on) => onHot(on ? thing.thing : undefined) : undefined}
						thing={thing}
					/>
				);
			})}
		</ol>
	);
}

/** A square's ring around the slot: how many steps away it is on the grid, diagonals counting one. */
function ring(index: number): number {
	const columns = Math.abs((index % COLUMNS) - (SLOT_AT % COLUMNS));
	const rows = Math.abs(Math.floor(index / COLUMNS) - Math.floor(SLOT_AT / COLUMNS));
	return Math.max(columns, rows);
}

/** How the floor's rings take to light, from the first to the last one settled, in milliseconds, for `count` squares. */
export function disclosureLength(count: number): number {
	let rings = 0;
	for (let index = 0; index <= count; index++) rings = Math.max(rings, ring(index));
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
