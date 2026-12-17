// Global as Home's floor (`GlobalBox`), the map on every step: rows of six squares, no frame, holding the person's own
// things the walk reached (`useBoxThings`): the model providers with their marks, This device, Session defaults,
// coding tools, AGENTS.md files and skills, each once its step is done or its thing placed (the card's hero morphed
// into it, sharing its name `thing-<step>`); the cells nothing fills yet dim, as Home's. A title above them (`title`);
// below them the session and its project framed (its `children`), then the step's caption as Home's lines under its
// floor, a swatch beside the words. On the provider step, while none is connected or one is on its way, the slot stands
// first, the flight's target (`GlobalStage`), and the provider lands there. A square opens the step that brought its
// thing in (`open`), back or forward. The floor gets a ring on `places` (the reference lit Global's label) and on the
// first screen draws itself in once the logo has built (`GlobalStage.built`).

import { ThisDevice } from "@earendil-works/p4/v1/environments";
import { AgentsFilesKind, SkillsKind } from "@earendil-works/p4/v1/prompt";
import { CodingToolsKind } from "@earendil-works/p4/v1/tools";
import { useMessages } from "@earendil-works/p4/v1/web";
import {
	type GlobalThing,
	ProviderSquare,
	SlotSquare,
	type SquareSize,
	ThingSquare,
} from "@earendil-works/p4/v1/web/home";
import { type ReactNode, useMemo } from "react";
import { type Landing, useGlobalStage } from "./global-stage.tsx";
import { messages } from "./messages.ts";
import type { MapProps } from "./step-props.ts";
import { TOUR_STEPS, type TourStep, type Track } from "./steps.ts";
import styles from "./strip.module.css";

/** The floor's squares' size: medium, so the map stays compact above the card (the flight lands at it: `MarkFlight`'s `size`). */
export const BOX_SQUARE: SquareSize = "medium";

/** What the box takes: the map's props, and what it frames below Global's things (the session and its project). */
export type GlobalBoxProps = MapProps & {
	/** Goes to a step done, the one a pressed square's thing came in on (`undefined`: the squares open nothing). */
	readonly open: ((step: TourStep) => void) | undefined;
	/** A line above the map, at its width (`undefined`: none). */
	readonly title: string | undefined;
	/** The step's caption, a line under the map (`undefined`: none). */
	readonly caption: string | undefined;
	readonly children: ReactNode;
};

/** Global's box (see the file's head). */
export function GlobalBox({ step, track, placed, open, title, caption, children }: GlobalBoxProps) {
	const { t } = useMessages(messages);
	const { landing, slot, built } = useGlobalStage();
	const box = useBox(step, track);
	const providers = box.filter((each) => each.own === "provider");
	const withSlot = slotShown(step, providers, landing);
	// Home's floor: whole rows of six, the cells nothing fills yet dim.
	const count = box.length + (withSlot ? 1 : 0);
	const empty = Math.max(COLUMNS, Math.ceil(count / COLUMNS) * COLUMNS) - count;
	return (
		<section
			className={styles.box}
			data-first={step === "logo" ? (built ? "built" : "building") : undefined}
			data-lit={step === "places" ? "" : undefined}
			data-tour-box=""
		>
			{title === undefined ? null : <p className={styles.title}>{title}</p>}
			<ol aria-label={t("global")} className={styles.floor}>
				{withSlot ? (
					<SlotSquare
						key="slot"
						label={t("slotLabel")}
						receiving={landing.kind === "flying" && landing.receiving}
						size={BOX_SQUARE}
						slotRef={slot}
					/>
				) : null}
				{box.map(({ own, thing }) => {
					// Its step, where the track brings it in: every square shown is of a step done, the current one opens nothing.
					const brings = bringsIn(own, track);
					const onOpen =
						open === undefined || brings === undefined || brings === step ? undefined : () => open(brings);
					return own === "provider" ? (
						<ProviderSquare
							active={step === "provider"}
							arrival={landing.kind === "landed" && landing.thing === thing.thing ? landing.arrival : "none"}
							key={thing.thing}
							onOpen={onOpen}
							size={BOX_SQUARE}
							thing={thing}
						/>
					) : (
						<ThingSquare
							active={OWN[own].step === step}
							hot={false}
							key={thing.thing}
							light={LIT}
							// The card's hero takes this name until placed: the square takes it over (the provider's flew in).
							morph={placed && OWN[own].step === step ? `thing-${step}` : undefined}
							onOpen={onOpen}
							size={BOX_SQUARE}
							thing={thing}
						/>
					);
				})}
				{Array.from({ length: empty }, (_, index) => (
					// biome-ignore lint/suspicious/noArrayIndexKey: the dim cells are alike, only their count changes.
					<li aria-hidden="true" className={styles.empty} key={index} />
				))}
			</ol>
			{children}
			{caption === undefined ? null : (
				// Keyed by its step, so each step's line rises in, as the card does.
				<div className={styles.caption} data-tour-caption="" key={step}>
					<span aria-hidden="true" className={styles.swatch} data-slot={withSlot ? "" : undefined} />
					<p>{caption}</p>
				</div>
			)}
		</section>
	);
}

/** Home's floor's columns. */
const COLUMNS = 6;

const LIT = { kind: "lit" } as const;

/** Whether the slot shows: on the provider step while none is connected, and while one is on its way to it. */
function slotShown(step: TourStep, providers: readonly BoxThing[], landing: Landing): boolean {
	if (landing.kind === "signed" || landing.kind === "flying") return true;
	return step === "provider" && providers.length === 0;
}

/** The person's own things the box holds, in its order (the reference's). */
type Own = "provider" | "machine" | "defaults" | "tools" | "agents" | "skills";

/** Each own thing: the step that brings it in on the coding track, the craft track's (`undefined`: never shown there). */
const OWN: { readonly [O in Own]: { readonly step: TourStep; readonly craft: TourStep | undefined } } = {
	provider: { step: "provider", craft: "provider" },
	machine: { step: "machine", craft: undefined },
	// The craft track walks no defaults step: its provider screen shows the defaults' model.
	defaults: { step: "defaults", craft: "provider" },
	tools: { step: "tools", craft: undefined },
	agents: { step: "agents", craft: undefined },
	skills: { step: "skills", craft: undefined },
};

const ORDER: readonly Own[] = ["provider", "machine", "defaults", "tools", "agents", "skills"];

/** The step that brings `own` in on `track` (`undefined`: the track never shows it). */
function bringsIn(own: Own, track: Track): TourStep | undefined {
	return track === "craft" ? OWN[own].craft : OWN[own].step;
}

/**
 * The person's own things in Global the walk reached at `step` in `track`, in the box's order (see `useBox`): what the
 * session's copies are made of. Inside `GlobalStage`.
 */
export function useBoxThings(step: TourStep, track: Track): readonly GlobalThing[] {
	const box = useBox(step, track);
	return useMemo(() => box.map((each) => each.thing), [box]);
}

/** One of the box's things, with which own thing it is. */
type BoxThing = { readonly own: Own; readonly thing: GlobalThing };

/**
 * The box's things at `step` in `track`, in its order: each own thing once the step that brings it in is done (the
 * furthest reached or before it, but not `step`), or is `step` and either done before or its thing placed; a provider also once it landed in the slot. Empty while
 * Global's things are read (or can't be).
 */
function useBox(step: TourStep, track: Track): readonly BoxThing[] {
	const { global, furthest, placedAt, landing } = useGlobalStage();
	const landed = landing.kind === "landed" ? landing.thing : undefined;
	return useMemo(() => {
		if (global.kind !== "ready") return NONE;
		const at = TOUR_STEPS.indexOf(step);
		const done = TOUR_STEPS.indexOf(furthest);
		const shown = ({ own, thing }: BoxThing): boolean => {
			const brings = bringsIn(own, track);
			if (brings === undefined) return false;
			const from = TOUR_STEPS.indexOf(brings);
			// The furthest step's thing waits for its placing there; once left, that step is done too.
			if (from === at) return from < done || placedAt === step || thing.thing === landed;
			return from <= done;
		};
		const owned: BoxThing[] = global.providers.map((thing) => ({ own: "provider", thing }));
		for (const thing of global.things) {
			const own = thing.defaults ? "defaults" : OWN_OF.get(thing.kind);
			if (own !== undefined) owned.push({ own, thing });
		}
		return ORDER.flatMap((own) => owned.filter((each) => each.own === own && shown(each)));
	}, [global, furthest, step, track, placedAt, landed]);
}

const NONE: readonly BoxThing[] = [];

/** The own things told by their kind (the providers come apart, Session defaults by `defaults`). */
const OWN_OF: ReadonlyMap<string, Own> = new Map<string, Own>([
	[ThisDevice.name, "machine"],
	[CodingToolsKind.name, "tools"],
	[AgentsFilesKind.name, "agents"],
	[SkillsKind.name, "skills"],
]);
