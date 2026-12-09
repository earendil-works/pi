// The coding app's rule over `SessionParts` (target §20, "The session frame"): `header` takes every entry, in plugin
// order, after the gear; `side` takes every entry, in plugin order, as the side pane's tabs (one entry: a pane with no
// tab bar). Which transcript and composer the frame shows is not the registry's: the `Transcript` and
// `SessionComposer` tokens, swapped through `Components`.

import type { SessionPart } from "@earendil-works/p4/v1/web";

/** A header item of `SessionParts`. */
export type HeaderPart = Extract<SessionPart, { readonly slot: "header" }>;

/** A side entry of `SessionParts`. */
export type SidePart = Extract<SessionPart, { readonly slot: "side" }>;

/** The frame's parts as the rule picks them from the registry's entries. */
export type FrameParts = { readonly header: readonly HeaderPart[]; readonly side: readonly SidePart[] };

/** The parts `entries` (the registry's value, in plugin order) give the frame. */
export function frameParts(entries: readonly SessionPart[]): FrameParts {
	const header: HeaderPart[] = [];
	const side: SidePart[] = [];
	for (const entry of entries) {
		switch (entry.slot) {
			case "header":
				header.push(entry);
				break;
			case "side":
				side.push(entry);
				break;
		}
	}
	return { header, side };
}
