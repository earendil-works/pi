// The onboarding app (`OnboardingAppView`, spec §3.3, §5), for owners only: drawn at home, it reads no path (named at a
// place it draws the same). Anyone else gets a plain line and Back to Home. It holds Global and the owner's progress
// (`Onboarding`, on the server), reads the facts of their real Pi and draws the step the address names in the
// reference's layout (`frame.tsx`): the head, Global's map (`GlobalBox` holding the session's frame, `SessionMap`, the
// step's caption under it) and the step's card (its sentence, `step-copy.ts`; its control, `STEP_VIEWS`; the session on
// a talking step; Next and Back). Each step change is a morph (`morph.ts`). On a thing step the thing shows big in the card until its
// sentence could be read, then moves into its square in the box (the provider once its mark landed there); Next waits
// for that, and for a gated step's fact. A track with no step goes where its owner left it (its first step when new or
// finished), in place; a step the track doesn't walk is corrected in place too. Next, Back and a first choice are
// history steps; each step reached is recorded on the server.

import { Button, Text } from "@earendil-works/elanor-react";
import { PI_WORKSPACE, type WorkspaceId } from "@earendil-works/p4/v1";
import { HomeApp } from "@earendil-works/p4/v1/home";
import {
	type AppProps,
	ErrorLine,
	type Held,
	homePath,
	NotAvailable,
	navigate,
	useAction,
	useHeld,
	useMe,
	useMessages,
	useWorkspace,
	type ViewRoute,
} from "@earendil-works/p4/v1/web";
import { useEffect, useMemo, useState } from "react";
import { Onboarding, type TrackProgress } from "./contract.ts";
import { CardFoot, type FirstLogo, TourBar, TourCard, TourFrame } from "./frame.tsx";
import { GlobalStage, useGlobalStage } from "./global-stage.tsx";
import { messages } from "./messages.ts";
import { morph, useMorphed } from "./morph.ts";
import styles from "./onboarding-app.module.css";
import type { OnboardingPiece } from "./onboarding-route.ts";
import { captionOf, STEP_COPY, sentenceOf } from "./step-copy.ts";
import type { MapProps, Opening, StepProps, TourMoves } from "./step-props.ts";
import { GlobalBox, SessionMap, STEP_VIEWS } from "./step-views.ts";
import {
	FIRST_STEP,
	hasBack,
	nextStep,
	nextWaits,
	previousStep,
	STEPS,
	stepIn,
	stepStates,
	TOUR_STEPS,
	type TourStep,
	type Track,
	trackSteps,
	walks,
} from "./steps.ts";
import { promptOf, TourChat } from "./tour-chat.tsx";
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

/** Where the tour can't go: not an owner (`words` none), or a hold failed (its words); Back to Home either way. */
function Away({ words }: { readonly words: string | undefined }) {
	const { t } = useMessages(messages);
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

/** Where the address puts the tour: the track (none on the first screen) as shown, and the step. */
type Shown = { readonly track: Track | undefined; readonly step: TourStep };

/** The tour (see the file's head): the address's corrections and the recorded progress, then the step shown. */
function Tour({ pi, held, tracks, route }: TourProps) {
	const piece = route.value;
	const progressOf = (track: Track | undefined) =>
		track === undefined ? undefined : tracks.find((each) => each.track === track);
	const progress = progressOf(piece.kind === "start" ? undefined : piece.track);
	// One per piece and progress (each kept while unchanged), so the effect replaces once.
	const correction = useMemo(() => correctionOf(piece, progress), [piece, progress]);
	useEffect(() => {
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
	const furthest =
		walking === undefined
			? shown.step
			: latest([seen[walking], stored?.finished ? trackSteps(walking).at(-1) : stored?.step, shown.step]);
	if (walking !== undefined && seen[walking] !== furthest) setSeen({ ...seen, [walking]: furthest });
	if (correction !== undefined || (piece.kind === "walk" && piece.step === undefined)) return null;
	return (
		<GlobalStage furthest={furthest} pi={pi}>
			<TourBar />
			<TourPage
				back={backOf(shown, route)}
				moves={moves}
				open={walking === undefined ? undefined : (step) => route.go({ kind: "walk", track: walking, step })}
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
	/** To a step done, a history step, from its square in the box (`undefined`: none, the first screen). */
	readonly open: ((step: TourStep) => void) | undefined;
};

/**
 * One step's page, inside the stage it shares with Global's box: the facts, the placing of the step's thing, the box
 * (`GlobalBox` holding `SessionMap`, the caption under it) and the card (sentence, hero's slot, control, session, Next
 * and Back).
 */
function TourPage({ pi, shown, progress, opening, moves, back, open }: TourPageProps) {
	const { t } = useMessages(messages);
	const { step } = shown;
	const track = shown.track ?? "craft";
	const facts = useTourFacts(pi, progress?.workspace ?? null);
	const states = useMemo(() => stepStates(facts, { track, step }), [facts, track, step]);
	const state = states[step];
	const placed = usePlacing(step, facts);
	const logo = useFirstLogo(step);
	const View = STEP_VIEWS[step];
	const session = progress?.workspace ?? null;
	const props: StepProps = { pi, step, track, state, facts, session, progress, opening, moves, placed };
	const map: MapProps = { pi, step, track, facts, placed };
	const standing = { step, track, state, placed };
	const caption = step === "logo" ? undefined : captionOf(standing);
	const live = facts.sessionFact.kind === "live" ? facts.sessionFact.session : undefined;
	// Only the coding track talks: the craft track is guided, no prompts and no chat.
	const talking = track === "coding" && STEPS[step].talks && live !== undefined;
	const box = (
		<GlobalBox
			{...map}
			caption={caption === undefined ? undefined : t(caption)}
			open={open}
			title={step === "logo" || talking ? undefined : t("configureYourPi")}
		>
			<SessionMap {...map} />
		</GlobalBox>
	);
	if (step === "logo")
		return (
			<TourFrame box={box} card={undefined} logo={logo} start={<View {...props} />} step={step} talking={false} />
		);
	const prompt = promptOf(step, facts);
	const card = (
		<TourCard
			chat={
				talking && live !== undefined ? (
					<TourChat prompt={prompt === undefined ? undefined : t(prompt)} session={live} />
				) : undefined
			}
			control={<View {...props} />}
			foot={
				<CardFoot
					back={back}
					next={nextOf(step, placed, moves)}
					// The provider step waits for a model too, in both tracks: no session starts without one.
					waits={!placed || nextWaits(track, step, state) || (step === "provider" && facts.defaultsModel !== true)}
				/>
			}
			hero={STEPS[step].thing && step !== "provider" ? { Icon: STEP_COPY[step].Icon, placed } : undefined}
			key={step}
			sentence={t(sentenceOf(standing))}
			step={step}
		/>
	);
	return <TourFrame box={box} card={card} logo={logo} start={null} step={step} talking={talking} />;
}

/** Next on `step` (`undefined`: none): never on the last step (its control ends the track), nor before a provider is placed. */
function nextOf(step: TourStep, placed: boolean, moves: TourMoves): (() => void) | undefined {
	if (step === "plugins" || (step === "provider" && !placed)) return undefined;
	return moves.next;
}

/**
 * Whether `step`'s thing is placed in the box (`true` on a step with no thing, and on a step done: gone back to), and
 * its placing: once the card has risen in (`PLACE_MS`), the agent's only once the agent is there, the hero moves into
 * its square (`morph`). The provider is placed by its own step, once its mark landed in the box.
 */
function usePlacing(step: TourStep, facts: TourFacts): boolean {
	const { furthest, placedAt, place } = useGlobalStage();
	const thing = STEPS[step].thing;
	const placed = !thing || placedAt === step || TOUR_STEPS.indexOf(step) < TOUR_STEPS.indexOf(furthest);
	const ready = step !== "agent" || facts.agent === true;
	useEffect(() => {
		if (placed || step === "provider" || !ready) return;
		const timer = setTimeout(() => morph(() => place(step)), PLACE_MS);
		return () => clearTimeout(timer);
	}, [placed, step, ready, place]);
	return placed;
}

/** How long the hero stays in the card: the card's rise (`frame.module.css`, 850 ms) and a moment to see it. */
const PLACE_MS = 1500;

/**
 * The first screen's logo: it builds itself on a first arrival there, and shows built once it has (Back to it, a Start
 * over after it played) or when the tour was opened at a later step (the reference's "opened later, shown built").
 */
function useFirstLogo(step: TourStep): FirstLogo {
	const { built, build } = useGlobalStage();
	const [openedAt] = useState(step);
	return useMemo(
		() => ({ built, shownBuilt: built || openedAt !== "logo", onBuilt: build }),
		[built, openedAt, build],
	);
}

/** The latest of `steps` in the tour's order (each `undefined`: none; one at least is a step). */
function latest(steps: readonly (TourStep | undefined)[]): TourStep {
	const indexes = steps.map((step) => (step === undefined ? -1 : TOUR_STEPS.indexOf(step)));
	return TOUR_STEPS[Math.max(...indexes)];
}

const IDLE: Opening = { kind: "idle" };
const PENDING: Opening = { kind: "pending" };

/** Where piece `piece` puts the tour (see `Shown`): the first screen at the logo, else a track's step. */
function shownOf(piece: OnboardingPiece): Shown {
	return piece.kind === "start"
		? { track: undefined, step: "logo" }
		: { track: piece.track, step: piece.step ?? "logo" };
}

/**
 * The piece `piece` is corrected to in place (`undefined`: none): a track alone goes where its owner left it (its
 * first step when new or finished); a step the track doesn't walk gets the next one it does.
 */
function correctionOf(piece: OnboardingPiece, progress: TrackProgress | undefined): OnboardingPiece | undefined {
	if (piece.kind === "start") return undefined;
	const { track, step } = piece;
	if (step === undefined) {
		const left = progress === undefined || progress.finished ? FIRST_STEP : stepIn(track, progress.step);
		return { kind: "walk", track, step: left === "logo" ? FIRST_STEP : left };
	}
	return walks(track, step) ? undefined : { kind: "walk", track, step: stepIn(track, step) };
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

/** The moves of piece `piece` the shell makes itself: Next and a first choice, history steps. */
function movesOf(piece: OnboardingPiece, route: ViewRoute<OnboardingPiece>): Pick<TourMoves, "next" | "choose"> {
	return {
		next: () => {
			if (piece.kind === "start") return;
			const after = nextStep(piece.track, piece.step ?? "logo");
			if (after !== undefined) route.go({ kind: "walk", track: piece.track, step: after });
		},
		choose: (track) => route.go({ kind: "walk", track, step: undefined }),
	};
}

/** Back from where the tour stands (`undefined`: none, before the step after the provider's), a history step. */
function backOf({ track, step }: Shown, route: ViewRoute<OnboardingPiece>): (() => void) | undefined {
	if (track === undefined || !hasBack(step)) return undefined;
	const before = previousStep(track, step);
	return before === undefined ? undefined : () => route.go({ kind: "walk", track, step: before });
}
