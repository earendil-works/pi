// What the head, the card and Global's box share (`GlobalStage`): whether the first screen's logo has built (`built`:
// the box draws itself in then, as the reference's), whose thing moved from the card into the box (`placedAt`: the
// shell's reading timer calls `place`, the reference's hero then block), the box's slot (the flight's target) and how a
// provider connected in the tour lands there. The card and the box are sibling trees of the shell, and an element is no
// page slot's value, so the shell wraps its frame in this provider and both read it (`useGlobalStage`).

import type { ThingId } from "@earendil-works/p4/v1";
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

/**
 * Where a provider connected in the tour stands: nothing under way (`none`); signed in, its card's mark the flight's
 * source (`signed`, none for a sign-in with no card: All model providers); on its way to the slot, which turns to take
 * it half way (`flying`); landed in the strip, flown in or appearing in place (`landed`).
 */
export type Landing =
	| { readonly kind: "none" }
	| { readonly kind: "signed"; readonly source: HTMLElement | null }
	| { readonly kind: "flying"; readonly receiving: boolean }
	| { readonly kind: "landed"; readonly thing: ThingId; readonly arrival: "flight" | "appear" };

/** The stage (see the file's head): the step whose thing was placed, the slot's element, the landing with its setter. */
export type Stage = {
	/** The step whose thing moved into the box (the latest placed; `undefined`: none yet). */
	readonly placedAt: TourStep | undefined;
	/** Places `step`'s thing: its hero leaves the card for its square in the box (the shell calls it inside `morph`). */
	readonly place: (step: TourStep) => void;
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

/** The stage the card and Global's box share, around the tour's frame. */
export function GlobalStage({ children }: { readonly children: ReactNode }) {
	const slot = useRef<HTMLLIElement>(null);
	const [landing, setLanding] = useState<Landing>(NO_LANDING);
	const [placedAt, place] = useState<TourStep>();
	const [built, setBuilt] = useState(false);
	const build = useCallback(() => setBuilt(true), []);
	const stage = useMemo(
		(): Stage => ({ placedAt, place, built, build, slot, landing, setLanding }),
		[placedAt, built, build, landing],
	);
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
