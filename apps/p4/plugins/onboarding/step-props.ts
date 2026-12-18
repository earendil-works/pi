// The interface between the tour's shell and its step views (spec §6, T-A's "step interface"): what every step view
// gets (`StepProps`), what Global's box and the session's frames in it get (`MapProps`), and what the session embedded
// in the card on a talking step gets (`ChatProps`). Step views never call the server: the shell's moves do. Types only.

import type { WorkspaceId } from "@earendil-works/p4/v1";
import type { TrackProgress } from "./contract.ts";
import type { StepState, TourStep } from "./steps.ts";
import type { TourFacts } from "./tour-facts.ts";

/** The moves a step view may make; the frame's Back and Next make the others. */
export type TourMoves = {
	/** To the next step (a history step), as Next does. */
	readonly next: () => void;
	/**
	 * Makes the track's session in Global (the server's `open`): on the first call, and again once it was archived or
	 * removed; the live one otherwise. Its progress shows in `StepProps.opening`, the session in `facts.sessionFact`.
	 */
	readonly openSession: () => void;
	/**
	 * Records that the track ended (the server's `finish`): on its final press, Open it in Coding. The call goes on when
	 * that press leaves the tour.
	 */
	readonly finish: () => void;
};

/** Where the last `openSession` stands: none asked (or done), under way, or refused with its words. */
export type Opening =
	| { readonly kind: "idle" }
	| { readonly kind: "pending" }
	| { readonly kind: "failed"; readonly error: string };

/**
 * What a step view gets: its control in the card, under the sentence and caption (`STEP_VIEWS`). A thing step's view
 * (`STEPS[step].thing`, the provider's aside) is drawn only once its thing is placed, in the hero's slot.
 */
export type StepProps = {
	/** Pi's id (Global), as its `info` gave it. */
	readonly pi: WorkspaceId;
	readonly step: TourStep;
	readonly state: StepState;
	readonly facts: TourFacts;
	/** The track's session as the server stores it (`null`: none made yet); whether it is live is `facts.sessionFact`. */
	readonly session: WorkspaceId | null;
	/** The owner's progress in the track as the server stores it (`undefined`: not begun). */
	readonly progress: TrackProgress | undefined;
	readonly opening: Opening;
	readonly moves: TourMoves;
	/** Whether the step's thing moved from the card into the box (`true` on a step with no thing). */
	readonly placed: boolean;
};

/**
 * What Global's box and the frames in it get: the step shown, and whether its thing is placed (`true` on a step with no
 * thing); the square of a thing placed on this step carries `morph="thing-<step>"`, so the hero glides into it.
 */
export type MapProps = {
	readonly pi: WorkspaceId;
	readonly step: TourStep;
	readonly facts: TourFacts;
	readonly placed: boolean;
};

/**
 * What the session embedded in the card gets on a talking step: the live session, and the words the step puts in its
 * composer's draft (`undefined`: the draft is left as it is), replacing what it held.
 */
export type ChatProps = {
	readonly session: WorkspaceId;
	readonly prompt: string | undefined;
};
