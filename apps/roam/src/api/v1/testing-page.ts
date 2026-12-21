// Pi Roam's API v1 for a plugin's page tests (`@earendil-works/pi-roam/v1/testing/page`): page stand-ins, a plugin's
// own page components and hooks on a page in jsdom against a stand-in server (`pageStandIns`, testing.md "The page,
// stand-ins"). Loaded first with `node --import @earendil-works/pi-roam/v1/testing/page` (its register,
// `testing/page/dom.ts`, before anything loads React DOM, and before the test's `.tsx` files load), then imported by
// the test files (`*.test.tsx`). It loads `/v1/testing/register` first, so a page test imports another plugin's
// contract from npm as a server test does. Its parts live in `testing/page/`.

import "./testing-register.ts";
import "./testing/page/dom.ts";

export type { SentFrame, SentHold } from "./testing/frames.ts";
export type { StandInAnswers, StandInCall } from "./testing/page/calls.ts";
export type { StandInFrames } from "./testing/page/frames.ts";
export { insertText } from "./testing/page/insert-text.ts";
export type {
	PlaceTick,
	StandInAgent,
	StandInFacts,
	StandInGroup,
	StandInLink,
	StandInPiPerson,
	StandInPlace,
	StandInPreference,
	StandInSelection,
	StandInShareRow,
	StandInThing,
	Standing,
} from "./testing/page/model.ts";
export {
	type PageStandIns,
	type PageStandInsOptions,
	pageStandIns,
	type StandInBehavior,
} from "./testing/page/page-stand-ins.ts";
export type { Move } from "./testing/page/recorded-window.ts";
export type { StandInRows, StandInValue } from "./testing/page/sources.ts";
export {
	type StandIn,
	type StandInList,
	type StandInThingArgs,
	standIn,
	standInRows,
	standInValue,
} from "./testing/page/stand-in.ts";
export type { ElementSize } from "./testing/page/window.ts";
