// The tour's session drawn in Global's box (`SessionMap`), as the reference's session frame, in Home's squares: once the
// session is live and the walk reached its step, a frame labelled "Session" holding the copies of what Global's box
// shows (Home's copy look), then what lives in it: a widget its agent made and its agent. Each shows from its own step
// on, so going back hides what came later: a widget from the make step; the agent once the card's hero is placed on the
// agent step (its square takes the hero's view-transition name, `thing-agent`, so the hero glides into it), and on
// every step after it.
//
// Motion, the reference's in Home's values: the frame rises in; on the session step the copies come in one after
// another (350 ms, then 120 ms apart), as Global's things flow into the new session; a thing that comes later (a
// widget) lights up as it arrives. Only on the frame's first arrival this visit: shown again (Back, then Next), it stands
// in place, its copies lit. With reduced motion only the tones fade.

import { idOf, type ThingId, type ThingListRow, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { WidgetKind } from "@earendil-works/pi-roam/v1/html-widgets";
import { AgentKind } from "@earendil-works/pi-roam/v1/sessions";
import { ErrorLine, useKindIcon, useMessages, useThings } from "@earendil-works/pi-roam/v1/web";
import { type GlobalThing, type SquareLight, type SquareTone, ThingSquare } from "@earendil-works/pi-roam/v1/web/home";
import { type ComponentType, useEffect, useId, useMemo, useState } from "react";
import { useGlobalStage } from "./global-stage.tsx";
import { messages } from "./messages.ts";
import styles from "./session-frame.module.css";
import type { TextKey } from "./step-copy.ts";
import type { MapProps } from "./step-props.ts";
import { TOUR_STEPS, type TourStep } from "./steps.ts";
import { BOX_SQUARE, useBoxThings } from "./strip.tsx";

/** The session (see the file's head). */
export function SessionMap(props: MapProps) {
	const { sessionFact } = props.facts;
	// From the session step on, as the reference: a session made already (a walk resumed) waits until then.
	if (sessionFact.kind !== "live" || TOUR_STEPS.indexOf(props.step) < TOUR_STEPS.indexOf("session")) return null;
	// Keyed by the session: a new one's squares come in afresh.
	return <SessionFrame key={sessionFact.session} map={props} session={sessionFact.session} />;
}

/** The session's frame: Global's copies, then what lives in it. */
function SessionFrame({ map, session }: { readonly map: MapProps; readonly session: WorkspaceId }) {
	const { step, placed } = map;
	const { t } = useMessages(messages);
	const labelId = useId();
	const iconOf = useKindIcon();
	const box = useBoxThings(step);
	const listed = useThings(session);
	const rows = listed.kind === "ready" ? listed.rows : undefined;
	const reached = (at: TourStep) => TOUR_STEPS.indexOf(step) >= TOUR_STEPS.indexOf(at);
	// `placed` is true on every step without a thing: only the agent step's says the agent is placed.
	const agentHere = TOUR_STEPS.indexOf(step) > TOUR_STEPS.indexOf("agent") || (step === "agent" && placed);
	const widgetHere = reached("make");
	const squares = useMemo(
		() =>
			rows === undefined ? undefined : sessionSquares(box, rows, { agent: agentHere, widget: widgetHere }, iconOf),
		[box, rows, agentHere, widgetHere, iconOf],
	);
	const { global, arrived, arrive } = useGlobalStage();
	// Read once: the frame's first showing this visit rises in, a later one stands in place.
	const [settled] = useState(() => arrived.has(`session:${session}`));
	useEffect(() => arrive(`session:${session}`), [arrive, session]);
	// The session can answer before Global. Don't remember the still-empty box as the first set of copies.
	const lightOf = useArrivals(global.kind === "ready" ? squares : undefined, step === "session" && !settled);
	const square = (each: SessionSquare) => (
		<ThingSquare
			active={activeIn(step, each)}
			// The word under the name only where it says more than the name: an agent called "Agent" says it once.
			caption={
				each.caption === undefined
					? undefined
					: { title: each.thing.name, line: t(each.caption) === each.thing.name ? undefined : t(each.caption) }
			}
			hot={false}
			key={each.thing.thing}
			// The agent arrives by the hero's morph, as the reference's block: no light-up of its own.
			light={each.place === "agent" && step === "agent" ? LIT : lightOf(each.thing.thing)}
			morph={each.place === "agent" && step === "agent" ? "thing-agent" : undefined}
			size={BOX_SQUARE}
			thing={each.thing}
			tone={each.tone}
		/>
	);
	return (
		<section
			aria-labelledby={labelId}
			className={styles.session}
			data-settled={settled ? "" : undefined}
			data-tour-session-frame={session}
		>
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
 * the reference's blocks), the word under its name ("App", "Agent"); a copy has none (a small square).
 */
type SessionSquare = {
	readonly thing: GlobalThing;
	readonly tone: SquareTone;
	readonly place: "copy" | "widget" | "agent";
	readonly caption?: TextKey;
};

/**
 * The session's squares in the reference's order: the copies of Global's box, the widgets living there, its agent; each
 * of the last two only once `here` says the walk reached it.
 */
function sessionSquares(
	box: readonly GlobalThing[],
	rows: readonly ThingListRow[],
	here: { readonly agent: boolean; readonly widget: boolean },
	iconOf: (kind: GlobalThing["kind"]) => ComponentType,
): readonly SessionSquare[] {
	const shown = rows.filter((row) => row.letIn);
	const own = (row: ThingListRow, place: "widget" | "agent", caption: TextKey): SessionSquare => ({
		thing: thingOf(row, iconOf(row.kind)),
		tone: "own",
		place,
		caption,
	});
	return [
		...box.map((thing): SessionSquare => ({ thing, tone: "copy", place: "copy" })),
		...(here.widget
			? shown
					.filter((row) => row.from === null && idOf(WidgetKind, row) !== undefined)
					.map((row) => own(row, "widget", "blockApp"))
			: []),
		...(here.agent
			? shown
					.filter((row) => row.from === null && idOf(AgentKind, row) !== undefined)
					.map((row) => own(row, "agent", "blockAgent"))
			: []),
	];
}

/** The first copy's delay after the frame rose in, and the time between two copies (the reference's). */
const FIRST_COPY = 350;
const COPY_STAGGER = 120;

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
							stagger ? { kind: "arriving", delay: FIRST_COPY + index * COPY_STAGGER } : LIT,
						]),
					)),
		[first, squares, stagger],
	);
	useEffect(() => {
		if (first === undefined && firstNow !== undefined) setFirst(firstNow);
	}, [first, firstNow]);
	// On a later step the session's own squares can show before Global's list arrives.
	return (thing) => (firstNow === undefined ? LIT : (firstNow.get(thing) ?? ARRIVING));
}

const LIT: SquareLight = { kind: "lit" };
const ARRIVING: SquareLight = { kind: "arriving", delay: 0 };

/** Whether `square` is the one the step is about: the agent, the widget. */
function activeIn(step: TourStep, { place }: SessionSquare): boolean {
	switch (step) {
		case "agent":
			return place === "agent";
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
