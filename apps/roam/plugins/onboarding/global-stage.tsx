// What the head, the card and Global's box share (`GlobalStage`): Global's things as Home draws them (`global`, through
// Home's `GlobalThingsOf`), the furthest step the owner reached in the track (`furthest`: its things stay in the box, its steps
// done, when they go back), what arrived already this visit (`arrived`: a thing moved from the card into the box, the
// shell's timer calling `arrive`, the reference's hero then block; Global turned a card; the session's frame), so going
// back and on again shows them in place, no arrival replayed; the provider of Session defaults' model (`chosen`: the box's
// provider square wears its mark), the box's slot (the flight's target) and how a
// provider connected in the tour lands there. The card and the box are sibling trees of the shell, and an element is no
// page slot's value, so the shell wraps its frame in this provider and both read it (`useGlobalStage`).

import type { ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useComponent } from "@earendil-works/pi-roam/v1/web";
import { type GlobalThings, GlobalThingsOf } from "@earendil-works/pi-roam/v1/web/home";
import { useNearestDefaults } from "@earendil-works/pi-roam/v1/web/sessions";
import {
	createContext,
	type Dispatch,
	type ReactNode,
	type RefObject,
	type SetStateAction,
	use,
	useCallback,
	useMemo,
	useRef,
	useState,
} from "react";
import { TOUR_STEPS, type TourStep } from "./steps.ts";

/** A mark's flight: from its card's mark into the slot. */
export type Flight = { readonly source: HTMLElement; readonly slot: HTMLLIElement };

/**
 * Where a provider connected in the tour stands: nothing under way (`none`); signed in, its card's mark the flight's
 * source (`signed`, none for a sign-in with no card: All model providers); on its way to the slot, which turns to take
 * it half way (`flying`, Home's flight holding it for a beat first; `flight` null: about to appear in place); landed
 * in the strip, flown in or appearing in place (`landed`).
 */
export type Landing =
	| { readonly kind: "none" }
	| { readonly kind: "signed"; readonly source: HTMLElement | null }
	| { readonly kind: "flying"; readonly receiving: boolean; readonly flight: Flight | null }
	| { readonly kind: "landed"; readonly thing: ThingId; readonly arrival: "flight" | "appear" };

/**
 * What can arrive in the box once: a step's thing (its hero moved into its square), Global turned its card on `places`
 * (`carded`), the session's frame (`session:` and its id).
 */
export type Arrival = TourStep | "carded" | `session:${string}`;

/** The stage (see the file's head): what arrived, the slot's element, the landing with its setter. */
export type Stage = {
	/** Global's things as Home draws them. */
	readonly global: GlobalThings;
	/** The furthest step the owner reached in the track: the steps before it are done, their things in the box. */
	readonly furthest: TourStep;
	/** What arrived in the box this visit: shown in place from then on, its arrival never replayed. */
	readonly arrived: ReadonlySet<Arrival>;
	/**
	 * Records an arrival: a step's thing placed (its hero leaves the card for its square in the box; the shell calls it
	 * inside `morph`), or another of `Arrival`'s.
	 */
	readonly arrive: (arrival: Arrival) => void;
	/** Takes an arrival back: the provider gone (its last one removed elsewhere), the step starting over. */
	readonly unarrive: (arrival: Arrival) => void;
	/** The provider of Global's Session defaults' model (`undefined`: none chosen, or still read). */
	readonly chosen: ThingId | undefined;
	readonly slot: RefObject<HTMLLIElement | null>;
	readonly landing: Landing;
	readonly setLanding: Dispatch<SetStateAction<Landing>>;
};

/** Nothing under way. */
export const NO_LANDING: Landing = { kind: "none" };

/** What the stage takes: Pi, whose things it reads, the furthest step reached (see `Stage`) and the tour's frame. */
export type GlobalStageProps = { readonly pi: WorkspaceId; readonly furthest: TourStep; readonly children: ReactNode };

/** The stage the card and Global's box share, around the tour's frame. */
export function GlobalStage({ pi, furthest, children }: GlobalStageProps) {
	const slot = useRef<HTMLLIElement>(null);
	const [landing, setLanding] = useState<Landing>(NO_LANDING);
	const [arrived, setArrived] = useState<ReadonlySet<Arrival>>(NONE_ARRIVED);
	const arrive = useCallback(
		(arrival: Arrival) => setArrived((was) => (was.has(arrival) ? was : new Set([...was, arrival]))),
		[],
	);
	const unarrive = useCallback(
		(arrival: Arrival) =>
			setArrived((was) => (was.has(arrival) ? new Set([...was].filter((each) => each !== arrival)) : was)),
		[],
	);
	const nearest = useNearestDefaults(pi);
	const chosen = nearest.kind === "ready" ? nearest.defaults?.model?.provider : undefined;
	const Things = useComponent(GlobalThingsOf);
	const local = useMemo(
		(): Omit<Stage, "global"> => ({ furthest, arrived, arrive, unarrive, chosen, slot, landing, setLanding }),
		[furthest, arrived, arrive, unarrive, chosen, landing],
	);
	// Without Home's token Global's things never come: the steps reading them wait, as while they load.
	if (Things === undefined)
		return (
			<Staged global={NO_THINGS} local={local}>
				{children}
			</Staged>
		);
	return (
		<Things pi={pi}>
			{(global) => (
				<Staged global={global} local={local}>
					{children}
				</Staged>
			)}
		</Things>
	);
}

const NO_THINGS: GlobalThings = { kind: "loading" };

const NONE_ARRIVED: ReadonlySet<Arrival> = new Set();

/**
 * Whether `step`'s thing is placed in the box: it arrived this visit, or its step is before the furthest reached (done:
 * going back shows it in place, its hero never shown again).
 */
export function isPlaced({ arrived, furthest }: Pick<Stage, "arrived" | "furthest">, step: TourStep): boolean {
	return arrived.has(step) || TOUR_STEPS.indexOf(step) < TOUR_STEPS.indexOf(furthest);
}

/** The stage's provider: `local` with Global's things, made anew only when either changed. */
function Staged({
	global,
	local,
	children,
}: {
	readonly global: GlobalThings;
	readonly local: Omit<Stage, "global">;
	readonly children: ReactNode;
}) {
	const stage = useMemo((): Stage => ({ ...local, global }), [local, global]);
	return <StageContext value={stage}>{children}</StageContext>;
}

/** The stage's context; `undefined` outside `GlobalStage`. */
const StageContext = createContext<Stage | undefined>(undefined);

/** The stage of the frame around; the shell draws every step view and map part inside `GlobalStage`. */
export function useGlobalStage(): Stage {
	const stage = use(StageContext);
	if (stage === undefined) throw new Error("onboarding: a Global step drawn outside GlobalStage");
	return stage;
}
