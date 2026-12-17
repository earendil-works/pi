// The tour's session drawn in Global's box (`SessionMap`), as the reference's session frame, in Home's squares: once the
// session is live and the walk reached its step, a frame labelled "Session" holding the copies of what Global's box
// shows (Home's copy look; the coding tools' copy struck through once the session disabled them), the project's
// instructions come down to it, then what lives in it: the widget its agent made and its agent. The agent shows once
// the card's hero is placed on the agent step (its square takes the hero's view-transition name, `thing-agent`, so the
// hero glides into it), on every step after it, and with the session in the craft track, which walks no agent step.
// Once the session sits in a project, the project's frame (its name, its instructions) holds the session's.
//
// Motion, the reference's in Home's values: the frame rises in; on the session step the copies come in one after
// another (600 ms, then 220 ms apart), as Global's things flow into the new session; a thing that comes later (a
// widget, the instructions) lights up as it arrives. With reduced motion only the tones fade.

import { idOf, type ThingId, type ThingListRow, type WorkspaceId } from "@earendil-works/p4/v1";
import { WidgetKind } from "@earendil-works/p4/v1/html-widgets";
import { InstructionsKind } from "@earendil-works/p4/v1/prompt";
import { AgentKind } from "@earendil-works/p4/v1/sessions";
import { CodingToolsKind } from "@earendil-works/p4/v1/tools";
import { ErrorLine, useKindIcon, useMessages, useThings } from "@earendil-works/p4/v1/web";
import {
	type GlobalThing,
	SquareGroup,
	type SquareLight,
	type SquareTone,
	ThingSquare,
} from "@earendil-works/p4/v1/web/home";
import { type ComponentType, useEffect, useId, useMemo, useState } from "react";
import { messages } from "./messages.ts";
import { RING_SETTLE_MS } from "./motion.ts";
import styles from "./session-frame.module.css";
import type { TextKey } from "./step-copy.ts";
import type { MapProps } from "./step-props.ts";
import { TOUR_STEPS, type TourStep } from "./steps.ts";
import { useBoxThings } from "./strip.tsx";

/** The session and its project (see the file's head). */
export function SessionMap(props: MapProps) {
	const { sessionFact, projectFact } = props.facts;
	// From the session step on, as the reference: a session made already (a walk resumed) waits until then.
	if (sessionFact.kind !== "live" || TOUR_STEPS.indexOf(props.step) < TOUR_STEPS.indexOf("session")) return null;
	// Keyed by the session: a new one's squares come in afresh.
	const session = <SessionFrame key={sessionFact.session} map={props} session={sessionFact.session} />;
	if (projectFact.kind !== "in") return session;
	return (
		<section className={styles.project} data-tour-project-frame={projectFact.project}>
			<ProjectGroup name={projectFact.name} project={projectFact.project} step={props.step} />
			{session}
		</section>
	);
}

/** The session's frame: Global's copies, then what lives in it. */
function SessionFrame({ map, session }: { readonly map: MapProps; readonly session: WorkspaceId }) {
	const { pi, step, track, placed, facts } = map;
	const { t } = useMessages(messages);
	const labelId = useId();
	const iconOf = useKindIcon();
	const box = useBoxThings(step, track);
	const listed = useThings(session);
	const rows = listed.kind === "ready" ? listed.rows : undefined;
	// `placed` is true on every step without a thing: only the agent step's says the agent is placed.
	const agentHere =
		track === "craft" || TOUR_STEPS.indexOf(step) > TOUR_STEPS.indexOf("agent") || (step === "agent" && placed);
	const toolsDisabled = facts.toolsDisabled === true;
	const squares = useMemo(
		() => (rows === undefined ? undefined : sessionSquares(box, rows, { agent: agentHere, toolsDisabled }, iconOf)),
		[box, rows, agentHere, toolsDisabled, iconOf],
	);
	const lightOf = useArrivals(squares, step === "session");
	const square = (each: SessionSquare) => (
		<ThingSquare
			active={activeIn(step, each)}
			caption={each.caption === undefined ? undefined : { title: t(each.caption), line: each.thing.name }}
			hot={false}
			key={each.thing.thing}
			// The agent arrives by the hero's morph, as the reference's block: no light-up of its own.
			light={each.place === "agent" && step === "agent" ? LIT : lightOf(each.thing.thing)}
			morph={each.place === "agent" && step === "agent" ? "thing-agent" : undefined}
			size={each.caption === undefined ? "small" : "large"}
			thing={each.thing}
			tone={each.tone}
		/>
	);
	return (
		<section aria-labelledby={labelId} className={styles.session} data-tour-session-frame={session}>
			<h3 className={styles.label} id={labelId}>
				{t("sessionLabel")}
			</h3>
			<div className={styles.row}>
				<ol className={styles.copies}>{squares?.filter((each) => each.caption === undefined).map(square)}</ol>
				<ol className={styles.own}>{squares?.filter((each) => each.caption !== undefined).map(square)}</ol>
			</div>
			{listed.kind === "failed" ? <ErrorLine text={listed.error} /> : null}
		</section>
	);
}

/**
 * A square of the session's frame: the thing, its look, what it is there and, for what lives there (a large square, as
 * the reference's blocks), its caption's title; a copy has none (a small square).
 */
type SessionSquare = {
	readonly thing: GlobalThing;
	readonly tone: SquareTone;
	readonly place: "copy" | "instructions" | "widget" | "agent";
	readonly caption?: TextKey;
};

/** What the session's squares show besides its things: whether its agent is shown yet, its coding tools disabled. */
type Shown = { readonly agent: boolean; readonly toolsDisabled: boolean };

/**
 * The session's squares in the reference's order: the copies of Global's box (the coding tools' struck through once
 * the session disabled them), the instructions come down from its project, the widgets living there, its agent.
 */
function sessionSquares(
	box: readonly GlobalThing[],
	rows: readonly ThingListRow[],
	{ agent, toolsDisabled }: Shown,
	iconOf: (kind: GlobalThing["kind"]) => ComponentType,
): readonly SessionSquare[] {
	const shown = rows.filter((row) => row.letIn);
	const copy = (row: ThingListRow): SessionSquare => ({
		thing: thingOf(row, iconOf(row.kind)),
		tone: "copy",
		place: "instructions",
	});
	const own = (row: ThingListRow, place: "widget" | "agent", caption: TextKey): SessionSquare => ({
		thing: thingOf(row, iconOf(row.kind)),
		tone: "own",
		place,
		caption,
	});
	return [
		...box.map(
			(thing): SessionSquare => ({
				thing,
				tone: toolsDisabled && thing.kind === CodingToolsKind.name ? "disabled" : "copy",
				place: "copy",
			}),
		),
		...shown.filter((row) => row.from !== null && idOf(InstructionsKind, row) !== undefined).map(copy),
		...shown
			.filter((row) => row.from === null && idOf(WidgetKind, row) !== undefined)
			.map((row) => own(row, "widget", "blockWidget")),
		...(agent
			? shown
					.filter((row) => row.from === null && idOf(AgentKind, row) !== undefined)
					.map((row) => own(row, "agent", "blockAgent"))
			: []),
	];
}

/**
 * The project's group: its name and the instructions living in it, each a large captioned square as the reference's
 * block (their name over the words they hold, the walk's own "Answer like a pirate.").
 */
function ProjectGroup({
	project,
	name,
	step,
}: {
	readonly project: WorkspaceId;
	readonly name: string;
	readonly step: TourStep;
}) {
	const { t } = useMessages(messages);
	const iconOf = useKindIcon();
	const listed = useThings(project, INSTRUCTIONS);
	const rows = useMemo(
		() => (listed.kind === "ready" ? listed.rows.filter((row) => row.letIn && row.from === null) : undefined),
		[listed],
	);
	return (
		<>
			<SquareGroup label={name} layout="captioned">
				{rows?.map((row) => (
					<ThingSquare
						active={step === "instructions"}
						caption={{ title: row.name, line: t("pirate") }}
						hot={false}
						key={row.thing}
						light={ARRIVING}
						size="large"
						thing={thingOf(row, iconOf(row.kind))}
					/>
				))}
			</SquareGroup>
			{listed.kind === "failed" ? <ErrorLine text={listed.error} /> : null}
		</>
	);
}

/** The project's instructions. */
const INSTRUCTIONS = { kind: InstructionsKind } as const;

/** The first copy's delay after the frame rose in, and the time between two copies (the reference's). */
const FIRST_COPY = 600;
const COPY_STAGGER = 220;

/**
 * How each square lights: those of the first answer lit (`stagger`: one after another, as Global's things flow into
 * the new session), each that comes later lighting up as it arrives. The first answer's lights are kept, so a square
 * still coming in keeps its timing as the list changes.
 */
function useArrivals(squares: readonly SessionSquare[] | undefined, stagger: boolean): (thing: ThingId) => SquareLight {
	const [first, setFirst] = useState<ReadonlyMap<ThingId, SquareLight>>();
	const firstNow = useMemo(
		() =>
			first ??
			(squares === undefined
				? undefined
				: new Map(
						squares.map(({ thing }, index): [ThingId, SquareLight] => [
							thing.thing,
							stagger
								? { kind: "arriving", delay: FIRST_COPY + index * COPY_STAGGER, duration: RING_SETTLE_MS }
								: LIT,
						]),
					)),
		[first, squares, stagger],
	);
	useEffect(() => {
		if (first === undefined && firstNow !== undefined) setFirst(firstNow);
	}, [first, firstNow]);
	return (thing) => firstNow?.get(thing) ?? ARRIVING;
}

const LIT: SquareLight = { kind: "lit" };
const ARRIVING: SquareLight = { kind: "arriving", delay: 0, duration: RING_SETTLE_MS };

/** Whether `square` is the one the step is about: the agent, the coding tools' copy, the widget, the instructions. */
function activeIn(step: TourStep, { place, thing }: SessionSquare): boolean {
	switch (step) {
		case "agent":
			return place === "agent";
		case "disable":
			return place === "copy" && thing.kind === CodingToolsKind.name;
		case "make":
			return place === "widget";
		default:
			return false;
	}
}

/** `row` as Home's square draws a thing. */
function thingOf(row: ThingListRow, Icon: ComponentType): GlobalThing {
	return { thing: row.thing, kind: row.kind, name: row.name, Icon, effect: ON, badge: "none", defaults: false };
}

const ON = { kind: "on" } as const;
