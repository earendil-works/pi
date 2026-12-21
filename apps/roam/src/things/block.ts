// Why device policy holds a thing back, or refuses a make or a write (target §4, "Device policy"): a block's reason and
// the layer that gives it, as the judgements answer it (`policy.ts`) and as lists and `ThingBlocks` carry it.
// Browser-safe: a manager's list row says why (`ThingListRow.blocked`).

import { obj, oneOf, opt } from "@earendil-works/pi-roam/v1";
// The config layers straight from their file: `/v1` re-exports this module, a value read at load needs its source.
import { ConfigLayer } from "../api/v1/shared/config-layer.ts";

/** Every block's reason: why a row, a make or a write is refused. */
export const BLOCK_REASONS = [
	"noMake",
	"notListed",
	"notAllowed",
	"checking",
	"invalid",
	"gone",
	"unregistered",
	"applying",
	"unapplied",
	"locked",
] as const;

/** Why a row, a make or a write is refused, and by which layer. */
export type Block = {
	readonly reason: (typeof BLOCK_REASONS)[number];
	/** The layer refusing (none for a reason no layer gives: a change under way, a thing gone, no registration). */
	readonly by?: ConfigLayer;
};

/** The schema of `Block` (`ThingBlocks`' answer). */
export const BlockSchema = obj({ reason: oneOf(...BLOCK_REASONS), by: opt(ConfigLayer) });
