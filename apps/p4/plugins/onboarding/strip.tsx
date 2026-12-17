// Global as the reference's box (`GlobalBox`), the map on every step: a frame labelled "Global" holding, as Home's large
// captioned squares (the reference's blocks: what the thing is, then its name; Session defaults their model, or "No
// model yet"), the person's own things the walk reached (`useBoxThings`): the model providers with their marks, This
// device, Session defaults, coding tools, AGENTS.md files and skills, each once its step is past or its thing placed
// (the card's hero morphed into it, sharing its name `thing-<step>`), the session and its project framed below them (its
// `children`). On the provider step, while none is connected or one is on its way, the slot stands first, the flight's
// target (`GlobalStage`), and the provider lands there. The frame lights on `places` (the reference lit Global's label)
// and on the first screen draws itself in once the logo has built (`GlobalStage.built`).

import type { WorkspaceId } from "@earendil-works/p4/v1";
import { ThisDevice } from "@earendil-works/p4/v1/environments";
import { AgentsFilesKind, SkillsKind } from "@earendil-works/p4/v1/prompt";
import { SessionDefaultsKind } from "@earendil-works/p4/v1/sessions";
import { CodingToolsKind } from "@earendil-works/p4/v1/tools";
import { useMessages } from "@earendil-works/p4/v1/web";
import {
	type GlobalThing,
	markTypeOf,
	ProviderSquare,
	SlotSquare,
	SquareGroup,
	type SquareSize,
	ThingSquare,
	useGlobalThings,
} from "@earendil-works/p4/v1/web/home";
import { useSessionModels } from "@earendil-works/p4/v1/web/providers";
import { type ReactNode, useMemo } from "react";
import { type Landing, useGlobalStage } from "./global-stage.tsx";
import { messages } from "./messages.ts";
import type { MapProps } from "./step-props.ts";
import { modelName } from "./steps/defaults.tsx";
import { useGlobalThing } from "./steps/global-thing.tsx";
import { TOUR_STEPS, type TourStep, type Track } from "./steps.ts";
import styles from "./strip.module.css";

/** The box's squares' size, the reference's blocks (the flight's target lands at it: `landingBox`). */
export const BOX_SQUARE: SquareSize = "large";

/** What the box takes: the map's props, and what it frames below Global's things (the session and its project). */
export type GlobalBoxProps = MapProps & { readonly children: ReactNode };

/** Global's box (see the file's head). */
export function GlobalBox({ pi, step, track, placed, children }: GlobalBoxProps) {
	const { t } = useMessages(messages);
	const { landing, slot, built } = useGlobalStage();
	const box = useBox(pi, step, track);
	const providers = box.filter((each) => each.own === "provider");
	const defaultsLine = useDefaultsLine(pi);
	// The reference's block: what the thing is, then its name (Session defaults: its model).
	const captionOf = (own: Own, thing: GlobalThing) => ({
		title: t(OWN_TITLE[own]),
		line: own === "defaults" ? (defaultsLine ?? "") : thing.name,
	});
	return (
		<section
			className={styles.box}
			data-first={step === "logo" ? (built ? "built" : "building") : undefined}
			data-lit={step === "places" ? "" : undefined}
			data-tour-box=""
		>
			<SquareGroup label={t("global")} layout="captioned">
				{slotShown(step, providers, landing) ? (
					<SlotSquare
						key="slot"
						label={t("slotLabel")}
						receiving={landing.kind === "flying" && landing.receiving}
						size={BOX_SQUARE}
						slotRef={slot}
					/>
				) : null}
				{box.map(({ own, thing }) =>
					own === "provider" ? (
						<ProviderSquare
							active={step === "provider"}
							arrival={landing.kind === "landed" && landing.thing === thing.thing ? landing.arrival : "none"}
							caption={captionOf(own, thing)}
							key={thing.thing}
							mark={markTypeOf(thing.kind)}
							size={BOX_SQUARE}
							thing={thing}
						/>
					) : (
						<ThingSquare
							active={OWN[own].step === step}
							caption={captionOf(own, thing)}
							hot={false}
							key={thing.thing}
							light={LIT}
							// The card's hero takes this name until placed: the square takes it over (the provider's flew in).
							morph={placed && OWN[own].step === step ? `thing-${step}` : undefined}
							size={BOX_SQUARE}
							thing={thing}
						/>
					),
				)}
			</SquareGroup>
			{children}
		</section>
	);
}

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

/** Each own thing's title under its square (the reference's block titles). */
const OWN_TITLE = {
	provider: "blockProvider",
	machine: "blockMachine",
	defaults: "blockDefaults",
	tools: "blockTools",
	agents: "blockAgents",
	skills: "blockSkills",
} as const satisfies { readonly [O in Own]: string };

const ORDER: readonly Own[] = ["provider", "machine", "defaults", "tools", "agents", "skills"];

/**
 * The person's own things in Global the walk reached at `step` in `track`, in the box's order (see `useBox`): what the
 * session's copies are made of. Inside `GlobalStage`.
 */
export function useBoxThings(pi: WorkspaceId, step: TourStep, track: Track): readonly GlobalThing[] {
	const box = useBox(pi, step, track);
	return useMemo(() => box.map((each) => each.thing), [box]);
}

/** One of the box's things, with which own thing it is. */
type BoxThing = { readonly own: Own; readonly thing: GlobalThing };

/**
 * The box's things at `step` in `track`, in its order: each own thing once the step that brings it in is past, or is
 * `step` and its thing placed; a provider also once it landed in the slot. Empty while Global's things are read (or
 * can't be).
 */
function useBox(pi: WorkspaceId, step: TourStep, track: Track): readonly BoxThing[] {
	const global = useGlobalThings(pi);
	const { placedAt, landing } = useGlobalStage();
	const landed = landing.kind === "landed" ? landing.thing : undefined;
	return useMemo(() => {
		if (global.kind !== "ready") return NONE;
		const at = TOUR_STEPS.indexOf(step);
		const shown = ({ own, thing }: BoxThing): boolean => {
			const brings = track === "craft" ? OWN[own].craft : OWN[own].step;
			if (brings === undefined) return false;
			const from = TOUR_STEPS.indexOf(brings);
			return from < at || (from === at && (placedAt === step || thing.thing === landed));
		};
		const owned: BoxThing[] = global.providers.map((thing) => ({ own: "provider", thing }));
		for (const thing of global.things) {
			const own = thing.defaults ? "defaults" : OWN_OF.get(thing.kind);
			if (own !== undefined) owned.push({ own, thing });
		}
		return ORDER.flatMap((own) => owned.filter((each) => each.own === own && shown(each)));
	}, [global, step, track, placedAt, landed]);
}

const NONE: readonly BoxThing[] = [];

/** The own things told by their kind (the providers come apart, Session defaults by `defaults`). */
const OWN_OF: ReadonlyMap<string, Own> = new Map<string, Own>([
	[ThisDevice.name, "machine"],
	[CodingToolsKind.name, "tools"],
	[AgentsFilesKind.name, "agents"],
	[SkillsKind.name, "skills"],
]);

/** What the defaults' line reads of Global's Session defaults: their values. */
const DEFAULTS = ["defaults"] as const;

/**
 * Session defaults' line under its square: the model new sessions use by its name, else "No model yet" (the reference's
 * block); `undefined` while either is read.
 */
function useDefaultsLine(pi: WorkspaceId): string | undefined {
	const { t } = useMessages(messages);
	const hold = useGlobalThing(pi, SessionDefaultsKind, DEFAULTS);
	const offered = useSessionModels(pi, "new");
	if (hold.kind !== "ready") return undefined;
	const { model } = hold.held.data.defaults;
	if (model === null) return t("noModelYet");
	return modelName(offered.kind === "ready" ? offered.rows : undefined, model);
}
