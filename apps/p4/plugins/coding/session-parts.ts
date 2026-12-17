// The coding app's rule over `SessionParts` (target §20, "The session frame").
// Which transcript and composer the frame shows is not the registry's: the `Transcript` and `SessionComposer` tokens,
// swapped through `Components`.

import { TerminalsPane } from "@earendil-works/p4/v1/web/terminals";
import type { SessionPart } from "@earendil-works/p4/v1/web/transcript";
import { SessionSettingsPart, ShelfPart } from "./contract.web.ts";

/** The session's own views follow Terminals in the + menu. */
const SESSION_MENU_PARTS = [ShelfPart.part, SessionSettingsPart.part];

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
	const ordered = menu.filter(({ part }) => !SESSION_MENU_PARTS.includes(part));
	const terminals = ordered.findIndex(({ part }) => part === TerminalsPane.part);
	const sessionParts = SESSION_MENU_PARTS.map((part) => menu.find((entry) => entry.part === part)).filter(
		(entry) => entry !== undefined,
	);
	ordered.splice(terminals < 0 ? ordered.length : terminals + 1, 0, ...sessionParts);
	return { header, side, menu: ordered };
}
