// What a workspace kind's plugin adds to a move (`MoveOptions`, target §8, §19): one step of its own after the commit.
// Asked before a move with where it goes: `undefined` offers nothing; an offer is a checkbox line in the move's dialog,
// run in order after the move.

import type {
	Context,
	FacetSelf,
	Host,
	KindName,
	MessageData,
	PiRoamPrincipal,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { thingsPlugin } from "./plugin.ts";

/** One option's offer for one move: its line, whether it is on at first, and its step after the move. */
export type MoveOffer = {
	readonly label: MessageData;
	readonly byDefault: boolean;
	/** Runs after the move committed; its refusal is shown, the move stands. */
	run(context: Context): Promise<unknown>;
};

/** What an option is asked: the moved workspace, its kind, and where it goes; the page's host to hold through. */
export type MoveOfferArgs = {
	readonly workspace: WorkspaceId;
	readonly kind: KindName;
	readonly to: WorkspaceId;
	readonly host: Host<PiRoamPrincipal>;
};

/** A workspace kind's plugin's option for moves of workspaces of `kinds` (see the file's head). */
export type MoveOption = {
	readonly kinds: readonly KindName[];
	/** Its offer for this move, or `undefined` when it has nothing to offer. */
	offer(args: MoveOfferArgs, context: Context): Promise<MoveOffer | undefined>;
};

/** Every plugin's move options, in plugin order. */
export const MoveOptions = thingsPlugin.registry<MoveOption, readonly MoveOption[]>("move-options", { version: 1 });

/** Registers `option` on the page (a plugin's web facet). */
export function moveOption(self: FacetSelf, option: MoveOption): void {
	self.contribute(MoveOptions, option);
}

/** The offers of `options` for the move `args` describes, in order (an option's throw is the caller's to show). */
export async function offersOf(
	options: readonly MoveOption[],
	args: MoveOfferArgs,
	context: Context,
): Promise<MoveOffer[]> {
	const offers: MoveOffer[] = [];
	for (const option of options) {
		if (!option.kinds.includes(args.kind)) continue;
		const offer = await option.offer(args, context);
		if (offer !== undefined) offers.push(offer);
	}
	return offers;
}
