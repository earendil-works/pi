// The tour's step table: its 12 steps in the order the tour walks them, each with the fact that makes it Done, what it
// waits for, whether Next waits for its fact, whether its thing is shown big before it moves into Global's box, and
// whether the session talks (the step's card in its chat); and the one rule that turns the facts into each step's
// state (Done, Set up, Now, Not yet), which the shell reads for Next and for each step's words. Data and pure functions
// only: the page reads the facts (`tour-facts.ts`), this file decides.

import { TOUR_STEPS, type TourStep } from "./contract.ts";

// The step names and tracks are the contract's (Home reads them); the step views import them from here with the rest.
export { TOUR_STEPS, TourStep, Track } from "./contract.ts";

/** The facts a step can be Done by, each read by `useTourFacts`. */
export type FactKey = "provider" | "defaultsModel" | "session" | "agent";

/**
 * What makes a step Done: a fact (`fact`), a thing a first start made, there unchanged (`seeded`: Set up), always
 * (`always`: nothing to make), or nothing (`none`: a step that shows or asks, never Done).
 */
export type StepDone =
	| { readonly kind: "fact"; readonly fact: FactKey }
	| { readonly kind: "seeded" }
	| { readonly kind: "always" }
	| { readonly kind: "none" };

/**
 * What a step's fact can only be made after: the tour's session. No fact waits for a model provider (the session can
 * be made without one); the walk does: the provider step's gate (`GATES`) holds Next until one and a model are chosen.
 */
export type Prerequisite = "session";

/** What a step's fact is, and what it waits for. */
export type StepFact = { readonly done: StepDone; readonly waits: Prerequisite | null };

/** One row of the step table (see the file's head). */
export type StepInfo = StepFact & {
	/**
	 * Whether its thing (one Global holds, or the session's agent) is first shown big in the card, then placed in the
	 * box once its sentence could be read (the reference's hero, then block).
	 */
	readonly thing: boolean;
	/** Whether the session talks: the step's card stands in its chat, above the composer, once the session is live. */
	readonly talks: boolean;
};

const FACT = (fact: FactKey): StepDone => ({ kind: "fact", fact });
const SEEDED: StepDone = { kind: "seeded" };
const ALWAYS: StepDone = { kind: "always" };
const NONE: StepDone = { kind: "none" };

/** The step table's shape: one row per step. */
export type StepTable = { readonly [S in TourStep]: StepInfo };

/** The step table (see the file's head and spec §4.3). */
export const STEPS: StepTable = {
	things: { done: ALWAYS, waits: null, thing: false, talks: false },
	provider: {
		done: FACT("provider"),
		waits: null,
		thing: true,
		talks: false,
	},
	machine: { done: SEEDED, waits: null, thing: true, talks: false },
	defaults: {
		done: FACT("defaultsModel"),
		waits: null,
		thing: true,
		talks: false,
	},
	tools: { done: SEEDED, waits: null, thing: true, talks: false },
	agents: { done: SEEDED, waits: null, thing: true, talks: false },
	skills: { done: SEEDED, waits: null, thing: true, talks: false },
	places: { done: ALWAYS, waits: null, thing: false, talks: false },
	session: {
		done: FACT("session"),
		waits: null,
		thing: false,
		talks: false,
	},
	agent: {
		done: FACT("agent"),
		waits: "session",
		thing: true,
		talks: false,
	},
	make: { done: NONE, waits: "session", thing: false, talks: true },
	anywhere: { done: NONE, waits: "session", thing: false, talks: true },
};

/**
 * What each step's Next waits for: the facts that must hold before the walk goes on (none: Next goes at once). The walk
 * is a wizard: a step is reached only through the ones before it, each gate holding (`blockedBefore`).
 */
export const GATES: { readonly [S in TourStep]: readonly FactKey[] } = {
	things: [],
	provider: ["provider", "defaultsModel"],
	machine: [],
	defaults: ["defaultsModel"],
	tools: [],
	agents: [],
	skills: [],
	places: [],
	session: ["session"],
	agent: ["agent"],
	make: [],
	anywhere: [],
};

/** Whether Next waits on `step`: a fact its gate needs doesn't hold yet, or is still read. */
export function nextWaits(step: TourStep, facts: FactValues): boolean {
	return GATES[step].some((fact) => facts[fact] !== true);
}

/**
 * The first step before `step` whose gate doesn't hold (`undefined`: none, or a fact still read): where the walk goes
 * back to, as Next could never have left it. A later step derives from the earlier ones' states.
 */
export function blockedBefore(step: TourStep, facts: FactValues): TourStep | undefined {
	for (const before of TOUR_STEPS.slice(0, TOUR_STEPS.indexOf(step))) {
		const values = GATES[before].map((fact) => facts[fact]);
		if (values.includes(undefined)) return undefined;
		if (values.includes(false)) return before;
	}
	return undefined;
}

/** The step after `step` (`undefined` after the last). */
export function nextStep(step: TourStep): TourStep | undefined {
	return TOUR_STEPS[TOUR_STEPS.indexOf(step) + 1];
}

/** The step before `step` (`undefined` before the first). */
export function previousStep(step: TourStep): TourStep | undefined {
	return TOUR_STEPS[TOUR_STEPS.indexOf(step) - 1];
}

/** The tour's first step: what a Pi is made of, before its first thing. */
export const FIRST_STEP: TourStep = TOUR_STEPS[0];

/** Whether Back shows on `step`: from the step after the first one on (the provider's). */
export function hasBack(step: TourStep): boolean {
	return step !== FIRST_STEP;
}

/** What the facts say, each fact `undefined` while it is read (see `TourFacts` in `tour-facts.ts`). */
export type FactValues = { readonly [F in FactKey]: boolean | undefined };

/** Why a step is Not yet: its fact waits for another step's (the session). */
export type NotYet = { readonly kind: "waits"; readonly on: Prerequisite };

/**
 * A step's state (spec §4.1): `loading` while its facts are read; `done` its fact holds; `set-up` a thing a first start
 * made, unchanged; `now` the current step, its fact not yet true; `not-yet` a fact that waits for another (`why`);
 * `open` any other step whose fact doesn't hold (no state to say).
 */
export type StepState =
	| { readonly kind: "loading" }
	| { readonly kind: "done" }
	| { readonly kind: "set-up" }
	| { readonly kind: "now" }
	| { readonly kind: "not-yet"; readonly why: NotYet }
	| { readonly kind: "open" };

/** Every step's state. */
export type StepStates = { readonly [S in TourStep]: StepState };

/** Every step's state, by the facts and the step shown (see `stateOf`). */
export function stepStates(facts: FactValues, current: TourStep): StepStates {
	// Built from every step of `TOUR_STEPS`: each key is there, which `fromEntries` can't type.
	return Object.fromEntries(TOUR_STEPS.map((step) => [step, stateOf(step, facts, current)])) as StepStates;
}

/**
 * `step`'s state, first rule that applies: a fact still read is `loading`; a fact that holds is Done (a
 * seeded thing Set up); a fact waiting for another is Not yet; the current step is Now; anything else is open.
 */
export function stateOf(step: TourStep, facts: FactValues, current: TourStep): StepState {
	const info = STEPS[step];
	switch (info.done.kind) {
		case "seeded":
			return SET_UP;
		case "always":
			return DONE;
		case "fact": {
			const holds = facts[info.done.fact];
			if (holds === undefined) return LOADING;
			if (holds) return DONE;
			break;
		}
		case "none":
			break;
	}
	if (info.waits !== null) {
		const ready = facts[PREREQUISITE_FACT[info.waits]];
		if (ready === undefined) return LOADING;
		if (!ready) return { kind: "not-yet", why: { kind: "waits", on: info.waits } };
	}
	return step === current ? NOW : OPEN;
}

/** The fact each prerequisite is. */
const PREREQUISITE_FACT = {
	session: "session",
} as const satisfies { readonly [P in Prerequisite]: FactKey };

const LOADING: StepState = { kind: "loading" };
const DONE: StepState = { kind: "done" };
const SET_UP: StepState = { kind: "set-up" };
const NOW: StepState = { kind: "now" };
const OPEN: StepState = { kind: "open" };
