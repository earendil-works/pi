// The onboarding app (`OnboardingAppView`, spec §3.3, §5), for owners only: drawn at home, it reads no path (named at a
// place it draws the same). Anyone else gets a plain line and Back to Home. It holds Global and the owner's progress
// (`Onboarding`, on the server), reads the facts of their real Pi and draws the step the address names in the
// reference's layout (`frame.tsx`): the head, Global's map (`GlobalBox` holding the session's frame, `SessionMap`, the
// step's caption under it) and the step's card (its sentence, `step-copy.ts`; its control, `STEP_VIEWS`; the session on
// a talking step; Next and Back). Each step change is a morph (`morph.ts`). On a thing step the thing shows big in the card until its
// sentence could be read, then moves into its square in the box (the provider once its mark landed there), on its
// first arrival only: going back and on again shows it in place. The walk is a wizard: Next waits for the step's gate
// (`GATES`: a provider and a model, the session, its agent) and a step past a gate that doesn't hold goes back to it. The address with no track is the coding track's (Home is the way in); a track
// with no step goes where its owner left it (its first step when new or finished), in place. Next and Back are history
// steps; each step reached is recorded on the server.

import { Button, Text } from "@earendil-works/elanor-react";
import { PI_WORKSPACE, type ThingId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { HomeApp } from "@earendil-works/pi-roam/v1/home";
import {
	type AppProps,
	ErrorLine,
	type Held,
	homePath,
	NotAvailable,
	navigate,
	useAction,
	useHeld,
	useLinks,
	useMe,
	useMessages,
	useWorkspace,
	type ViewRoute,
} from "@earendil-works/pi-roam/v1/web";
import { useChrome } from "@earendil-works/pi-roam/v1/web/chrome";
import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from "react";
import { Onboarding, type TrackProgress } from "./contract.ts";
import { TourBar, type TourBarProps, TourCard, TourFrame, TourNav } from "./frame.tsx";
import { GlobalStage, isPlaced, useGlobalStage } from "./global-stage.tsx";
import { messages } from "./messages.ts";
import { morph, useMorphed } from "./morph.ts";
import styles from "./onboarding-app.module.css";
import type { OnboardingPiece } from "./onboarding-route.ts";
import { captionOf, STEP_COPY, sentenceOf } from "./step-copy.ts";
import type { MapProps, Opening, StepProps, TourMoves } from "./step-props.ts";
import { GlobalBox, SessionMap, STEP_VIEWS } from "./step-views.ts";
import { SessionWidget } from "./steps/make.tsx";
import { TourShare } from "./steps/share.tsx";
import {
	blockedBefore,
	FIRST_STEP,
	hasBack,
	nextStep,
	nextWaits,
	previousStep,
	STEPS,
	stepStates,
	TOUR_STEPS,
	type TourStep,
	type Track,
} from "./steps.ts";
import { TourChat } from "./tour-chat.tsx";
import { type TourFacts, useTourFacts } from "./tour-facts.ts";

/** What the app reads of Global: its id. */
const INFO = ["info"] as const;

/** What the app reads of the owner's onboarding: their tracks. */
const TRACKS = ["tracks"] as const;

/** The onboarding app (see the file's head): owners only, then Global's and the progress's holds, then the tour. */
export function OnboardingAppView({ route }: AppProps<OnboardingPiece>) {
	const me = useMe();
	if (me === undefined) return null;
	if (me.kind !== "person" || !me.owner) return <Away words={undefined} />;
	return <Owned route={route} />;
}

/** Global's and the owner's progress's holds, each in its four states. */
function Owned({ route }: { readonly route: ViewRoute<OnboardingPiece> }) {
	const global = useWorkspace(PI_WORKSPACE, INFO);
	const onboarding = useHeld(Onboarding, {}, TRACKS);
	if (global.kind === "loading" || onboarding.kind === "loading") return null;
	if (global.kind === "failed") return <Away words={global.error} />;
	if (onboarding.kind === "failed") return <Away words={onboarding.error} />;
	if (global.kind === "unavailable" || onboarding.kind === "unavailable") return <NotAvailable />;
	return (
		<Tour
			held={onboarding.held}
			pi={global.held.data.info.workspace}
			route={route}
			tracks={onboarding.held.data.tracks}
		/>
	);
}

/** Where the tour can't go: not an owner (`words` none), or a hold failed (its words); Back to Home either way, the chrome shown. */
function Away({ words }: { readonly words: string | undefined }) {
	const { t } = useMessages(messages);
	useChrome(true);
	return (
		<div className={styles.away} data-tour-away={words === undefined ? "not-owner" : "failed"}>
			{words === undefined ? <Text>{t("onlyOwners")}</Text> : <ErrorLine text={words} />}
			<Button hierarchy="secondary" onClick={() => navigate(homePath([], HomeApp))}>
				{t("backHome")}
			</Button>
		</div>
	);
}

/** The owner's onboarding as the page holds it (its tracks read). */
type OnboardingHeld = Held<typeof Onboarding, typeof TRACKS>;

/** What the tour takes: Pi's id, the owner's onboarding and its tracks, the app's route. */
type TourProps = {
	readonly pi: WorkspaceId;
	readonly held: OnboardingHeld;
	readonly tracks: readonly TrackProgress[];
	readonly route: ViewRoute<OnboardingPiece>;
};

/** Where the address puts the tour: the track and the step. */
type Shown = { readonly track: Track; readonly step: TourStep };

/** The tour (see the file's head): the address's corrections and the recorded progress, then the step shown. */
function Tour({ pi, held, tracks, route }: TourProps) {
	const piece = route.value;
	const progressOf = (track: Track) => tracks.find((each) => each.track === track);
	const progress = piece.kind === "start" ? undefined : progressOf(piece.track);
	// One per piece and progress (each kept while unchanged), so the effect replaces once.
	const correction = useMemo(() => correctionOf(piece, progress), [piece, progress]);
	// Before the page paints: the step it would have drawn never flashes.
	useLayoutEffect(() => {
		if (correction !== undefined) route.replace(correction);
	}, [correction, route]);
	useReached(piece, progress, held);
	const opener = useAction(held.plain);
	// Its own action: a finish pressed while a session is being made is no busy answer.
	const finisher = useAction(held.plain);
	const opening = useMemo(
		(): Opening =>
			opener.pending ? PENDING : opener.error === undefined ? IDLE : { kind: "failed", error: opener.error },
		[opener.pending, opener.error],
	);
	const moves = useMemo(
		(): TourMoves => ({
			...movesOf(piece, route),
			openSession: () => {
				if (piece.kind !== "start") void opener.run((ctx) => held.plain.open({ track: piece.track }, ctx));
			},
			finish: () => {
				if (piece.kind !== "start") void finisher.run((ctx) => held.plain.finish({ track: piece.track }, ctx));
			},
		}),
		[piece, route, opener, finisher, held],
	);
	// The page shows the address's step one change late, each change a morph (`useMorphed`).
	const target = useMemo(() => shownOf(piece), [piece]);
	const shown = useMorphed(target);
	// The furthest step seen per track this visit: going back keeps the steps after it done (the server keeps only the
	// last step reached). Set while drawing, React's way to keep up with a value: the next draw finds it the same.
	const [seen, setSeen] = useState<{ readonly [T in Track]?: TourStep }>({});
	const walking = shown.track;
	const stored = progressOf(walking);
	const furthest = latest([seen[walking], stored?.finished ? TOUR_STEPS.at(-1) : stored?.step, shown.step]);
	if (seen[walking] !== furthest) setSeen({ ...seen, [walking]: furthest });
	const links = useLinks();
	// End the tour: on the last step it opens the track's session in Coding, the track finished; before it, Home.
	const session = shown.step === "anywhere" ? stored?.workspace : null;
	const end = session
		? {
				href: links.href({ kind: "workspace", workspace: session }, { kind: "app", app: CodingApp }),
				onClick: moves.finish,
				leave: () => {
					moves.finish();
					links.open({ kind: "workspace", workspace: session }, { kind: "app", app: CodingApp });
				},
			}
		: undefined;
	if (correction !== undefined || (piece.kind === "walk" && piece.step === undefined)) return null;
	return (
		<GlobalStage furthest={furthest} pi={pi}>
			<TourPage
				back={backOf(shown, route)}
				bar={{ end }}
				moves={moves}
				open={(step) => route.go({ kind: "walk", track: walking, step })}
				rewind={(step) => route.replace({ kind: "walk", track: walking, step })}
				opening={opening}
				pi={pi}
				progress={stored}
				shown={shown}
			/>
		</GlobalStage>
	);
}

/** What the page of one step takes: Pi's id, where the tour stands, the owner's progress there, the moves. */
type TourPageProps = {
	readonly pi: WorkspaceId;
	readonly shown: Shown;
	readonly progress: TrackProgress | undefined;
	readonly opening: Opening;
	readonly moves: TourMoves;
	/** Back (`undefined`: not shown). */
	readonly back: (() => void) | undefined;
	/** To a step done, a history step, from its square in the box. */
	readonly open: (step: TourStep) => void;
	/** To an earlier step in place: one whose gate doesn't hold, the step shown reached past it. */
	readonly rewind: (step: TourStep) => void;
	/** The tour's bar, but Back and Next, which the page puts in it or not. */
	readonly bar: Omit<TourBarProps, "nav">;
};

/**
 * One step's page, inside the stage it shares with Global's box: the facts, the placing of the step's thing, the box
 * (`GlobalBox` holding `SessionMap`), the card (sentence, caption, hero's slot, control, session) and
 * Back and Next.
 */
function TourPage({ pi, shown, progress, opening, moves, back, open, rewind, bar }: TourPageProps) {
	const { t } = useMessages(messages);
	const { step } = shown;
	const facts = useTourFacts(pi, progress?.workspace ?? null);
	// The thing a card in the session opened last, kept with its session (another session shows its own).
	const [opened, setOpened] = useState<{ readonly session: WorkspaceId; readonly thing: ThingId }>();
	const states = useMemo(() => stepStates(facts, step), [facts, step]);
	// A wizard: a step past one whose gate doesn't hold (reached by an address, a walk resumed, a provider removed
	// elsewhere) goes back to it in place, before the page paints.
	const blocked = blockedBefore(step, facts);
	useLayoutEffect(() => {
		if (blocked !== undefined) rewind(blocked);
	}, [blocked, rewind]);
	const state = states[step];
	const placed = usePlacing(step, facts);
	const View = STEP_VIEWS[step];
	const session = progress?.workspace ?? null;
	const props: StepProps = { pi, step, state, facts, session, progress, opening, moves, placed };
	const map: MapProps = { pi, step, facts, placed };
	const standing = { step, state, placed };
	const caption = captionOf(standing);
	const live = facts.sessionFact.kind === "live" ? facts.sessionFact.session : undefined;
	const talking = STEPS[step].talks && live !== undefined;
	const openBeside = useCallback(
		(thing: ThingId) => {
			if (live !== undefined) setOpened({ session: live, thing });
		},
		[live],
	);
	// A thing a card in the session opened (what the agent made) sits beside the session, under the box.
	const widget = talking && opened?.session === live ? opened?.thing : undefined;
	const box = (
		<>
			<GlobalBox {...map} open={open} title={talking ? undefined : t("configureYourPi")}>
				<SessionMap {...map} />
			</GlobalBox>
			{live === undefined || widget === undefined ? null : <SessionWidget session={live} widget={widget} />}
		</>
	);
	const { Icon, name } = STEP_COPY[step];
	const card = (
		<TourCard
			caption={caption === undefined ? undefined : t(caption)}
			control={<View {...props} />}
			// The provider's thing has no hero: its mark flies in from its control.
			hero={STEPS[step].thing && name !== undefined ? { Icon, name: t(name), placed } : undefined}
			key={step}
			sentence={t(sentenceOf(standing))}
			step={step}
		/>
	);
	const nav = (
		<TourNav back={back} next={step === "anywhere" ? undefined : moves.next} waits={nextWaits(step, facts)} />
	);
	// Talking, the card and Back and Next stand in the session, above its composer. The make step has none: the session
	// alone, its intro over the composer in the middle of the screen, on every visit (once the person asked anything, the
	// talk so far in a short box under it), until the agent opens what it made beside it; and the tip on the
	// composer's Share, which goes on to the anywhere step. There a phone's box covers the window and shrinks into the
	// phone, the card filling it, and the tour's bar's End the tour opens the session in Coding,
	// the track finished.
	// Out of a talk Back and Next sit in the tour's bar, by its presses, the bar in the frame right under the card.
	if (blocked !== undefined) return null;
	if (!talking || live === undefined)
		return <TourFrame bar={<TourBar {...bar} nav={nav} />} box={box} card={card} layout="page" step={step} />;
	const asking = step === "make" && widget === undefined;
	const chat = (
		<TourChat
			intro={
				asking ? (
					<>
						<h1>{t("craftTitle")}</h1>
						<p>{t("craftLead")}</p>
					</>
				) : null
			}
			onOpen={openBeside}
			asked={facts.asked}
			session={live}
			share={<TourShare pi={pi} session={live} tip={step === "make" ? { onDone: moves.next } : undefined} />}
		>
			{step === "make" || step === "anywhere" ? null : (
				<>
					{card}
					{nav}
				</>
			)}
		</TourChat>
	);
	// On the anywhere step the bar sits right under the phone, and before the first ask on the make step under the
	// composer, as out of a talk under the card; else at the window's bottom, under the session.
	if (step === "anywhere")
		return (
			<TourFrame
				bar={<TourBar {...bar} nav={null} />}
				box={null}
				card={
					<div className={styles.phoneStep}>
						<div className={styles.phone} data-tour-phone="">
							<div className={styles.sheet} data-tour-sheet="">
								{card}
							</div>
							<div aria-hidden="true" className={styles.chrome} data-tour-phone-chrome="" />
						</div>
					</div>
				}
				layout="phone"
				step={step}
			/>
		);
	if (asking)
		return <TourFrame bar={<TourBar {...bar} nav={null} />} box={box} card={chat} layout="ask" step={step} />;
	return (
		<>
			<TourBar {...bar} nav={null} />
			<TourFrame bar={null} box={box} card={chat} layout="talk" step={step} />
		</>
	);
}

/**
 * Whether `step`'s thing is placed in the box (`true` on a step with no thing), and its placing: on its first arrival
 * only, once the card has risen in (`PLACE_MS`), the agent's only once the agent is there, the hero moves into its
 * square (`morph`). A thing placed once, or of a step before the furthest reached, stays placed: going back and on
 * again shows it in the box, no hero (`isPlaced`). The provider is placed by its own step, once its mark landed.
 */
function usePlacing(step: TourStep, facts: TourFacts): boolean {
	const stage = useGlobalStage();
	const { arrive } = stage;
	const placed = !STEPS[step].thing || isPlaced(stage, step);
	const ready = step !== "agent" || facts.agent === true;
	useEffect(() => {
		if (placed || step === "provider" || !ready) return;
		const timer = setTimeout(() => morph(() => arrive(step), "place"), PLACE_MS);
		return () => clearTimeout(timer);
	}, [placed, step, ready, arrive]);
	return placed;
}

/** How long the hero stays in the card: the card's rise (`frame.module.css`, 480 ms) and a moment to see it. */
const PLACE_MS = 800;

/** The latest of `steps` in the tour's order (each `undefined`: none; one at least is a step). */
function latest(steps: readonly (TourStep | undefined)[]): TourStep {
	const indexes = steps.map((step) => (step === undefined ? -1 : TOUR_STEPS.indexOf(step)));
	return TOUR_STEPS[Math.max(...indexes)];
}

const IDLE: Opening = { kind: "idle" };
const PENDING: Opening = { kind: "pending" };

/** Where piece `piece` puts the tour (see `Shown`); a piece still to be corrected (`correctionOf`) at the first step. */
function shownOf(piece: OnboardingPiece): Shown {
	return piece.kind === "start"
		? { track: "coding", step: FIRST_STEP }
		: { track: piece.track, step: piece.step ?? FIRST_STEP };
}

/**
 * The piece `piece` is corrected to in place (`undefined`: none): no track is the coding track; a track alone goes where
 * its owner left it (its first step when new or finished).
 */
function correctionOf(piece: OnboardingPiece, progress: TrackProgress | undefined): OnboardingPiece | undefined {
	if (piece.kind === "start") return { kind: "walk", track: "coding", step: undefined };
	if (piece.step !== undefined) return undefined;
	const step = progress === undefined || progress.finished ? FIRST_STEP : progress.step;
	return { kind: "walk", track: piece.track, step };
}

/**
 * Records each step the owner reaches in a track on the server (`reach`), whatever brought them there (Next, Back, a
 * link). Only while no call is out; once it answered, the next difference is written, so the last step reached is the
 * one kept. The track's end is no arrival: its final press records it (`TourMoves.finish`).
 */
function useReached(piece: OnboardingPiece, progress: TrackProgress | undefined, held: OnboardingHeld): void {
	const action = useAction(held.plain);
	const walked = piece.kind === "walk" && piece.step !== undefined ? piece : undefined;
	const track = walked?.track;
	const step = walked?.step;
	const reach = track !== undefined && step !== undefined && progress?.step !== step;
	useEffect(() => {
		if (action.pending || !reach || track === undefined || step === undefined) return;
		// `overlap`: a step written twice (StrictMode's replayed effect) is the same write; the next difference waits
		// for the last call's answer.
		void action.overlap((ctx) => held.plain.reach({ track, step }, ctx));
	}, [action, held, track, step, reach]);
}

/** Next, a history step, which the shell makes itself. */
function movesOf(piece: OnboardingPiece, route: ViewRoute<OnboardingPiece>): Pick<TourMoves, "next"> {
	return {
		next: () => {
			if (piece.kind === "start" || piece.step === undefined) return;
			const after = nextStep(piece.step);
			if (after !== undefined) route.go({ kind: "walk", track: piece.track, step: after });
		},
	};
}

/** Back from where the tour stands (`undefined`: none, before the step after the provider's), a history step. */
function backOf({ track, step }: Shown, route: ViewRoute<OnboardingPiece>): (() => void) | undefined {
	if (!hasBack(step)) return undefined;
	const before = previousStep(step);
	return before === undefined ? undefined : () => route.go({ kind: "walk", track, step: before });
}
