// What the machine keeps with each kept terminal of this plugin (pi-env's `tag`): its owner (the session it was opened
// in), its id, its number, and the name and folder it was opened with. Enough to list a terminal no row of this Pi holds any more
// (its session archived or removed while the machine was away, a lost row) in the machine's Settings, and to find a
// started program whose id was never stored. Read back from the machine: a trust boundary, checked by its schema.

import { checkValue, FolderPath, int, lit, obj, opt, SessionId, type Static, str, union } from "@earendil-works/p4/v1";
import { TerminalId } from "./contract.ts";

/** Whom a kept terminal belongs to: a session (later a workspace may own one: a field, not a fixed shape). */
export const KeptOwner = union([obj({ kind: lit("session"), session: SessionId })]);

/** Whom a kept terminal belongs to (see `KeptOwner`). */
export type KeptOwner = Static<typeof KeptOwner>;

/** A kept terminal's tag as this plugin writes it at the open. */
export const KeptTag = obj({
	owner: KeptOwner,
	terminal: TerminalId,
	number: int({ min: 1 }),
	name: str(),
	folder: opt(FolderPath),
});

/** A kept terminal's tag (see `KeptTag`). */
export type KeptTag = Static<typeof KeptTag>;

/** `tag` as the machine gave it back, when it is one of this plugin's; none for anything else. */
export function tagOf(tag: unknown): KeptTag | undefined {
	// Checked against `KeptTag` just before: the machine's data.
	return checkValue(KeptTag, tag) === undefined ? (tag as KeptTag) : undefined;
}
