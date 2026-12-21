// Global as Home's floor (`GlobalBox`), the map on every step: rows of six squares, no frame, holding the person's own
// things the walk reached (`useBoxThings`): the model provider in use with its mark, This device, Session defaults,
// coding tools, AGENTS.md files and skills, each once its step is done or its thing placed (the card's hero morphed
// into it, sharing its name `thing-<step>`); the cells nothing fills yet dim, as Home's. A title above them (`title`);
// below them the session framed (its `children`). On `places` Global becomes a card of its own, labelled
// (`useCarded`: the lit floor first, then the card glides out around it), and stays one after it, holding its floor
// and the session's card: places nested as cards. On the provider step, while none is connected or one is on its way,
// the slot stands first, the flight's target (`GlobalStage`), and the provider lands there. A square opens the step
// that brought its thing in (`open`), back or forward. The floor gets a ring on `places` until Global is its card (the
// reference lit Global's label).

import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { AgentsFilesKind, SkillsKind } from "@earendil-works/pi-roam/v1/prompt";
import { CodingToolsKind } from "@earendil-works/pi-roam/v1/tools";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import {
	type GlobalThing,
	ProviderSquare,
	SlotSquare,
	type SquareSize,
	ThingSquare,
} from "@earendil-works/pi-roam/v1/web/home";
import { type ReactNode, useEffect, useMemo } from "react";
import { isPlaced, type Landing, useGlobalStage } from "./global-stage.tsx";
import { messages } from "./messages.ts";
import { morph } from "./morph.ts";
import type { MapProps } from "./step-props.ts";
import { TOUR_STEPS, type TourStep } from "./steps.ts";
import styles from "./strip.module.css";

/** The floor's squares' size: medium, so the map stays compact above the card (the flight lands at it: `MarkFlight`'s `size`). */
export const BOX_SQUARE: SquareSize = "medium";

/** What the box takes: the map's props, and what it frames below Global's things (the session). */
export type GlobalBoxProps = MapProps & {
	/** Goes to a step done, the one a pressed square's thing came in on (`undefined`: the squares open nothing). */
	readonly open: ((step: TourStep) => void) | undefined;
	/** A line above the map, at its width (`undefined`: none). */
	readonly title: string | undefined;
	readonly children: ReactNode;
};

/** Global's box (see the file's head). */
export function GlobalBox({ step, placed, open, title, children }: GlobalBoxProps) {
	const { t } = useMessages(messages);
	const { landing, slot } = useGlobalStage();
	const box = useBox(step);
	const carded = useCarded(step);
	const providers = box.filter((each) => each.own === "provider");
	const withSlot = slotShown(step, providers, landing);
	// Home's floor: whole rows of six, the cells nothing fills yet dim.
	const count = box.length + (withSlot ? 1 : 0);
	const empty = Math.max(COLUMNS, Math.ceil(count / COLUMNS) * COLUMNS) - count;
	return (
		<section
			className={styles.box}
			data-lit={step === "things" || (step === "places" && !carded) ? "" : undefined}
			data-tour-box=""
		>
			{title === undefined ? null : <p className={styles.title}>{title}</p>}
			<div className={styles.global} data-carded={carded ? "" : undefined}>
				<h3 className={styles.globalLabel}>{t("global")}</h3>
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
					{box.map(({ own, thing, waits }) => {
						// Its cell kept, dim, while its hero is in the card: the squares after it stay put.
						if (waits) return <li aria-hidden="true" className={styles.empty} key={thing.thing} />;
						// Its step: every square shown is of a step done, the current one opens nothing.
						const onOpen = open === undefined || own === step ? undefined : () => open(own);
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
								active={own === step}
								hot={false}
								key={thing.thing}
								light={LIT}
								// The card's hero takes this name until placed: the square takes it over (the provider's flew in).
								morph={placed && own === step ? `thing-${step}` : undefined}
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
			</div>
		</section>
	);
}

/**
 * Whether Global shows as a card (see the file's head): on every step after `places`; on `places` once its lit floor
 * was seen, on its first arrival only, glided (`morph`); never before it.
 */
function useCarded(step: TourStep): boolean {
	const stage = useGlobalStage();
	const { arrive } = stage;
	// Turned already this visit, or `places` is behind the furthest step: going back shows the card, no glide again.
	const turned = stage.arrived.has("carded") || isPlaced(stage, "places");
	useEffect(() => {
		if (step !== "places" || turned) return;
		const timer = setTimeout(() => morph(() => arrive("carded"), "place"), CARD_MS);
		return () => clearTimeout(timer);
	}, [step, turned, arrive]);
	return TOUR_STEPS.indexOf(step) > TOUR_STEPS.indexOf("places") || (step === "places" && turned);
}

/** How long the lit floor stands on `places` before Global becomes its card: the card's rise and a moment to see it. */
const CARD_MS = 1200;

/** Home's floor's columns. */
const COLUMNS = 6;

const LIT = { kind: "lit" } as const;

/** Whether the slot shows: on the provider step while none is connected, and while one is on its way to it. */
function slotShown(step: TourStep, providers: readonly BoxThing[], landing: Landing): boolean {
	if (landing.kind === "signed" || landing.kind === "flying") return true;
	return step === "provider" && providers.length === 0;
}

/** The person's own things the box holds, each named after the step that brings it in. */
type Own = "provider" | "machine" | "defaults" | "tools" | "agents" | "skills";

/** The box's order (the reference's). */
const ORDER: readonly Own[] = ["provider", "machine", "defaults", "tools", "agents", "skills"];

/**
 * The person's own things in Global the walk reached at `step`, in the box's order (see `useBox`): what the
 * session's copies are made of. Inside `GlobalStage`.
 */
export function useBoxThings(step: TourStep): readonly GlobalThing[] {
	const box = useBox(step);
	return useMemo(() => box.filter((each) => !each.waits).map((each) => each.thing), [box]);
}

/** One of the box's things, with which own thing it is and whether it waits for its hero (its cell kept, empty). */
type BoxThing = { readonly own: Own; readonly thing: GlobalThing; readonly waits: boolean };

/**
 * The box's things at `step`, in its order: each own thing once the step that brings it in is done (the
 * furthest reached or before it, but not `step`); `step`'s own waits (its cell kept, empty) until placed there (once:
 * `isPlaced`), a provider shown once placed or landed in the slot. The model providers are one square: the provider of
 * Session defaults' model, else the one landed, else the first; a model picked of another provider changes its mark in
 * place, no arrival. Empty while Global's things are read (or can't be).
 */
function useBox(step: TourStep): readonly BoxThing[] {
	const { global, furthest, arrived, chosen, landing } = useGlobalStage();
	const landed = landing.kind === "landed" ? landing.thing : undefined;
	return useMemo(() => {
		if (global.kind !== "ready") return NONE;
		const at = TOUR_STEPS.indexOf(step);
		const done = TOUR_STEPS.indexOf(furthest);
		const placed = (own: Own) => isPlaced({ arrived, furthest }, own);
		const placing = (own: Own, thing: GlobalThing): BoxThing | undefined => {
			const from = TOUR_STEPS.indexOf(own);
			if (from !== at) return from <= done ? { own, thing, waits: false } : undefined;
			// The provider lands by flight: shown once landed, or placed.
			if (own === "provider") return landed !== undefined || placed(own) ? { own, thing, waits: false } : undefined;
			// The step's own thing waits for its hero on its first arrival.
			return { own, thing, waits: !placed(own) };
		};
		const { providers } = global;
		const provider =
			providers.find((each) => each.thing === chosen) ??
			providers.find((each) => each.thing === landed) ??
			providers[0];
		const owned: { readonly own: Own; readonly thing: GlobalThing }[] =
			provider === undefined ? [] : [{ own: "provider", thing: provider }];
		for (const thing of global.things) {
			const own = thing.defaults ? "defaults" : OWN_OF.get(thing.kind);
			if (own !== undefined) owned.push({ own, thing });
		}
		return ORDER.flatMap((own) =>
			owned.flatMap((each) => (each.own === own ? (placing(each.own, each.thing) ?? []) : [])),
		);
	}, [global, furthest, step, arrived, chosen, landed]);
}

const NONE: readonly BoxThing[] = [];

/** The own things told by their kind (the providers come apart, Session defaults by `defaults`). */
const OWN_OF: ReadonlyMap<string, Own> = new Map<string, Own>([
	[ThisDevice.name, "machine"],
	[CodingToolsKind.name, "tools"],
	[AgentsFilesKind.name, "agents"],
	[SkillsKind.name, "skills"],
]);
