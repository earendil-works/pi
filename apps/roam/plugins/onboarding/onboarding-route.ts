// The onboarding app's piece of the address (`onboardingRoute`): nothing (no track given: the app goes on to the one
// track, coding), a track alone (`/-/coding`: where its owner left it, filled in by the app from the server), a track
// and a step (`/-/coding/places`). `parse` is a trust boundary: anything may be typed into an address, so an unknown
// track or step is `undefined` and the host falls back to the app's own address, no track given.

import { checkValue } from "@earendil-works/pi-roam/v1";
import type { RouteShape } from "@earendil-works/pi-roam/v1/web";
import { TourStep, Track } from "./steps.ts";

/** Where the tour is (see the file's head). */
export type OnboardingPiece =
	| { readonly kind: "start" }
	| { readonly kind: "walk"; readonly track: Track; readonly step: TourStep | undefined };

/** No track given: the app goes on to the coding track. */
export const START: OnboardingPiece = { kind: "start" };

/** The onboarding app's piece (see the file's head); nothing is hosted below it. */
export const onboardingRoute: RouteShape<OnboardingPiece> = {
	parse: (segments) => {
		const [track, step, ...rest] = segments;
		if (track === undefined) return { value: START, inner: [] };
		if (rest.length > 0 || !isTrack(track)) return undefined;
		if (step === undefined) return walk(track, undefined);
		return isStep(step) ? walk(track, step) : undefined;
	},
	format: (piece) => {
		switch (piece.kind) {
			case "start":
				return [];
			case "walk":
				return piece.step === undefined ? [piece.track] : [piece.track, piece.step];
		}
	},
};

/** A walk's parse. */
function walk(track: Track, step: TourStep | undefined) {
	return { value: { kind: "walk", track, step } as const, inner: [] };
}

/** Whether address segment `segment` names a track. */
function isTrack(segment: string): segment is Track {
	return checkValue(Track, segment) === undefined;
}

/** Whether address segment `segment` names a step. */
function isStep(segment: string): segment is TourStep {
	return checkValue(TourStep, segment) === undefined;
}
