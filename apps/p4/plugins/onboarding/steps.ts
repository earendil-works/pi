// The tour's step table: its 17 steps in the order the coding track walks them, each with whether the craft track walks
// it (and its fact and wait there where they differ), the fact that makes it Done, what it waits for, whether the
// coding track's Next waits for its fact, whether its thing is shown big before it moves into Global's box, and whether
// the coding track's session talks in its card; and the one rule that turns the facts into each step's state (Done, Set
// up, Now, Not yet), which the shell reads for Next and for each step's words. Data and pure functions only: the page
// reads the facts (`tour-facts.ts`), this file decides.

import { TOUR_STEPS, type TourStep, type Track } from "./contract.ts";

// The step names and tracks are the contract's (Home reads them); the step views import them from here with the rest.
export { TOUR_STEPS, TourStep, Track } from "./contract.ts";

/** The facts a step can be Done by, each read by `useTourFacts`. */
export type FactKey =
	| "provider"
	| "defaultsModel"
	| "session"
	| "agent"
	| "toolsDisabled"
	| "widget"
	| "project"
	| "instructions"
	| "shared"
	| "sessionShared";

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
 * What a step's fact can only be made after: the tour's session, its project. No step waits for a model provider: the
 * session is made without one (as the reference), its composer then saying no model answers.
 */
export type Prerequisite = "session" | "project";

/** What a step's fact is, and what it waits for, in one track. */
export type StepFact = { readonly done: StepDone; readonly waits: Prerequisite | null };

/** One row of the step table (see the file's head). */
export type StepInfo = StepFact & {
	/** Whether the craft track walks it; the coding track walks every step. */
	readonly craft: boolean;
	/** Its fact and wait in the craft track where they differ from the coding track's (`done`, `waits`). */
	readonly inCraft?: StepFact;
	/** Whether the coding track's Next waits for its fact (the reference's gates); the craft track never waits. */
	readonly gate: boolean;
	/**
	 * Whether its thing (one Global holds, or the session's agent) is first shown big in the card, then placed in the
	 * box once its sentence could be read (the reference's hero, then block); Next waits for the placing.
	 */
	readonly thing: boolean;
	/** Whether the coding track's session talks in its card (embedded under the step's control), once it is live. */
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
	logo: { craft: true, done: NONE, waits: null, gate: false, thing: false, talks: false },
	provider: {
		craft: true,
		done: FACT("provider"),
		waits: null,
		gate: true,
		thing: true,
		talks: false,
	},
	machine: { craft: false, done: SEEDED, waits: null, gate: false, thing: true, talks: false },
	defaults: {
		craft: false,
		done: FACT("defaultsModel"),
		waits: null,
		gate: true,
		thing: true,
		talks: false,
	},
	tools: { craft: false, done: SEEDED, waits: null, gate: false, thing: true, talks: false },
	agents: { craft: false, done: SEEDED, waits: null, gate: false, thing: true, talks: false },
	skills: { craft: false, done: SEEDED, waits: null, gate: false, thing: true, talks: false },
	places: { craft: true, done: ALWAYS, waits: null, gate: false, thing: false, talks: false },
	session: {
		craft: true,
		done: FACT("session"),
		waits: null,
		gate: true,
		thing: false,
		talks: false,
	},
	agent: {
		craft: false,
		done: FACT("agent"),
		waits: "session",
		gate: true,
		thing: true,
		talks: false,
	},
	ask: { craft: false, done: NONE, waits: "session", gate: false, thing: false, talks: true },
	disable: {
		craft: false,
		done: FACT("toolsDisabled"),
		waits: "session",
		gate: true,
		thing: false,
		talks: true,
	},
	make: {
		craft: false,
		done: FACT("widget"),
		waits: "session",
		gate: false,
		thing: false,
		talks: true,
	},
	project: {
		craft: false,
		done: FACT("project"),
		waits: "session",
		gate: true,
		thing: false,
		talks: true,
	},
	instructions: {
		craft: false,
		done: FACT("instructions"),
		waits: "project",
		gate: true,
		thing: false,
		talks: true,
	},
	share: {
		craft: true,
		done: FACT("shared"),
		waits: "project",
		// The craft track shares its session (no project there), and never waits for it.
		inCraft: { done: FACT("sessionShared"), waits: "session" },
		gate: false,
		thing: false,
		talks: true,
	},
	plugins: { craft: true, done: NONE, waits: null, gate: false, thing: false, talks: true },
};

/** Whether `track` walks `step`. */
export function walks(track: Track, step: TourStep): boolean {
	return track === "coding" || STEPS[step].craft;
}

/** The step `track` walks after `step` (`undefined` after the last). */
export function nextStep(track: Track, step: TourStep): TourStep | undefined {
	return TOUR_STEPS.slice(TOUR_STEPS.indexOf(step) + 1).find((each) => walks(track, each));
}

/** The step `track` walks before `step` (`undefined` before the first). */
export function previousStep(track: Track, step: TourStep): TourStep | undefined {
	return TOUR_STEPS.slice(0, TOUR_STEPS.indexOf(step)).findLast((each) => walks(track, each));
}

/** `step` where `track` walks it, else the next step it walks. */
export function stepIn(track: Track, step: TourStep): TourStep {
	return walks(track, step) ? step : (nextStep(track, step) ?? "plugins");
}

/** The first step past the first screen: where a track starts. */
export const FIRST_STEP: TourStep = "provider";

/**
 * Whether Back shows on `step`: from the step after the provider's on (the coding track's `machine`, as the
 * reference; the craft track's screen 3, `places`).
 */
export function hasBack(step: TourStep): boolean {
	return TOUR_STEPS.indexOf(step) > TOUR_STEPS.indexOf(FIRST_STEP);
}

/** `step`'s fact and wait in `track`. */
export function factIn(track: Track, step: TourStep): StepFact {
	const info = STEPS[step];
	return track === "craft" ? (info.inCraft ?? info) : info;
}

/** The steps `track` walks, in order. */
export function trackSteps(track: Track): readonly TourStep[] {
	return TOUR_STEPS.filter((step) => walks(track, step));
}

/** What the facts say, each fact `undefined` while it is read (see `TourFacts` in `tour-facts.ts`). */
export type FactValues = { readonly [F in FactKey]: boolean | undefined };

/** Why a step is Not yet: its fact waits for another step's (a model provider, the session, the project). */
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

/** Where the owner stands: the track walked (as shown) and the step shown. */
export type Standing = { readonly track: Track; readonly step: TourStep };

/** Every step's state. */
export type StepStates = { readonly [S in TourStep]: StepState };

/** Every step's state, by the facts and where the reader stands (see `stateOf`). */
export function stepStates(facts: FactValues, standing: Standing): StepStates {
	// Built from every step of `TOUR_STEPS`: each key is there, which `fromEntries` can't type.
	return Object.fromEntries(TOUR_STEPS.map((step) => [step, stateOf(step, facts, standing)])) as StepStates;
}

/**
 * `step`'s state in `track`, first rule that applies: a fact still read is `loading`; a fact that holds is Done (a
 * seeded thing Set up); a fact waiting for another is Not yet; the current step is Now; anything else is open.
 */
export function stateOf(step: TourStep, facts: FactValues, { track, step: current }: Standing): StepState {
	const info = factIn(track, step);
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
	project: "project",
} as const satisfies { readonly [P in Prerequisite]: FactKey };

const LOADING: StepState = { kind: "loading" };
const DONE: StepState = { kind: "done" };
const SET_UP: StepState = { kind: "set-up" };
const NOW: StepState = { kind: "now" };
const OPEN: StepState = { kind: "open" };

/** Whether Next waits on the current step: the coding track, a gated step, its fact not made yet (spec §4.3). */
export function nextWaits(track: Track, step: TourStep, state: StepState): boolean {
	return track === "coding" && STEPS[step].gate && (state.kind === "now" || state.kind === "loading");
}
