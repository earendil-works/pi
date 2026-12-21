// The coding app's rule over `SessionParts` (target §20, "The session frame").
// Which transcript and composer the frame shows is not the registry's: the `Transcript` and `SessionComposer` tokens,
// swapped through `Components`.

import type { SessionPart } from "@earendil-works/pi-roam/v1/web/transcript";

/** A header item of `SessionParts`. */
export type HeaderPart = Extract<SessionPart, { readonly slot: "header" }>;

/** A side entry of `SessionParts`. */
export type SidePart = Extract<SessionPart, { readonly slot: "side" }>;

/** The frame's parts as the rule picks them from the registry's entries. */
export type FrameParts = {
	readonly header: readonly HeaderPart[];
	readonly side: readonly SidePart[];
	/** The side entries the area's "+" menu offers (`opens: "menu"`). */
	readonly menu: readonly SidePart[];
};

/** The parts `entries` (the registry's value, in plugin order) give the frame. */
export function frameParts(entries: readonly SessionPart[]): FrameParts {
	const header: HeaderPart[] = [];
	const side: SidePart[] = [];
	const menu: SidePart[] = [];
	for (const entry of entries) {
		switch (entry.slot) {
			case "header":
				header.push(entry);
				break;
			case "side":
				side.push(entry);
				if (entry.opens === "menu") menu.push(entry);
				break;
		}
	}
	return { header, side, menu };
}
