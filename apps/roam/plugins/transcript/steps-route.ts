// The steps view's piece of the address (`~side/pi.transcript.steps/<conversation>/<run>[/<step>]`): the conversation,
// the run by its first step's id and the step opened in it. No piece is the view without a run.

import { checkValue } from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { RouteShape } from "@earendil-works/pi-roam/v1/web";
import type { StepsSpot } from "./contract.web.ts";

/** The steps view's route shape: a run and its opened step, or none. */
export const stepsRoute: RouteShape<StepsSpot | undefined> = {
	parse: (segments) => {
		const [conversation, run, step, ...rest] = segments;
		if (conversation === undefined) return { value: undefined, inner: [] };
		// Segments of the address: the conversation checked against its brand's schema before it is taken as one.
		if (checkValue(ConversationKey, conversation) !== undefined || run === undefined || run === "") return undefined;
		if (rest.length > 0 || step === "") return undefined;
		return {
			value: { conversation: conversation as ConversationKey, run, ...(step === undefined ? {} : { step }) },
			inner: [],
		};
	},
	format: (spot) =>
		spot === undefined
			? []
			: spot.step === undefined
				? [spot.conversation, spot.run]
				: [spot.conversation, spot.run, spot.step],
};
