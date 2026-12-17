// What the head, the card and Global's box share (`GlobalStage`): Global's things as Home draws them (`global`, through
// Home's `GlobalThingsOf`), whether the first screen's logo has built (`built`: the box draws itself in then, as the
// reference's), the furthest step the owner reached in the track (`furthest`: its things stay in the box, its steps
// done, when they go back), whose thing moved from the card into the box (`placedAt`: the
// shell's timer calls `place`, the reference's hero then block), the box's slot (the flight's target) and how a
// provider connected in the tour lands there. The card and the box are sibling trees of the shell, and an element is no
// page slot's value, so the shell wraps its frame in this provider and both read it (`useGlobalStage`).

import type { ThingId, WorkspaceId } from "@earendil-works/p4/v1";
import { useComponent } from "@earendil-works/p4/v1/web";
import { type GlobalThings, GlobalThingsOf } from "@earendil-works/p4/v1/web/home";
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
import type { TourStep } from "./steps.ts";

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

/** The stage (see the file's head): the step whose thing was placed, the slot's element, the landing with its setter. */
export type Stage = {
	/** Global's things as Home draws them. */
	readonly global: GlobalThings;
	/** The furthest step the owner reached in the track: the steps before it are done, their things in the box. */
	readonly furthest: TourStep;
	/** The step whose thing moved into the box (the latest placed; `undefined`: none yet). */
	readonly placedAt: TourStep | undefined;
	/**
	 * Places `step`'s thing: its hero leaves the card for its square in the box (the shell calls it inside `morph`);
	 * `undefined` takes the provider back out when it is disconnected.
	 */
	readonly place: (step: TourStep | undefined) => void;
	/** Whether the first screen's logo has built itself (the head's `BuildingLogo`): the box draws itself in then. */
	readonly built: boolean;
	/** The logo has built (its `onBuilt`, also when shown built at once). */
	readonly build: () => void;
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
	const [placedAt, place] = useState<TourStep>();
	const [built, setBuilt] = useState(false);
	const build = useCallback(() => setBuilt(true), []);
	const Things = useComponent(GlobalThingsOf);
	const local = useMemo(
		(): Omit<Stage, "global"> => ({ furthest, placedAt, place, built, build, slot, landing, setLanding }),
		[furthest, placedAt, built, build, landing],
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
