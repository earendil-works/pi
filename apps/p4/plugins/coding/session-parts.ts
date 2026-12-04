// The coding app's rule over its registry (target §20): `transcript` and `composer` take the first entry by plugin
// name, else the transcript plugin's `Transcript` and `SessionComposer`; `header` takes every entry, in plugin order.
// A second entry for a single slot is used by nobody while the first is there; when the first goes, the next applies.

import { SessionComposer, Transcript } from "@earendil-works/p4/v1/web";
import type { CodingSessionPart } from "./contract.web.ts";

/** The frame's parts as the rule picks them from the registry's entries. */
export type FrameParts = {
	readonly Transcript: Extract<CodingSessionPart, { readonly slot: "transcript" }>["Transcript"];
	readonly Composer: Extract<CodingSessionPart, { readonly slot: "composer" }>["Composer"];
	readonly header: readonly Extract<CodingSessionPart, { readonly slot: "header" }>[];
};

/** The parts `entries` (the registry's value, in plugin order) give the frame. */
export function frameParts(entries: readonly CodingSessionPart[]): FrameParts {
	let transcript: FrameParts["Transcript"] | undefined;
	let composer: FrameParts["Composer"] | undefined;
	const header: Extract<CodingSessionPart, { readonly slot: "header" }>[] = [];
	for (const entry of entries) {
		switch (entry.slot) {
			case "transcript":
				transcript ??= entry.Transcript;
				break;
			case "composer":
				composer ??= entry.Composer;
				break;
			case "header":
				header.push(entry);
				break;
		}
	}
	return { Transcript: transcript ?? Transcript, Composer: composer ?? SessionComposer, header };
}
