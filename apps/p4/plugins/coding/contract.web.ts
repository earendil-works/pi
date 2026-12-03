// The coding app's own registry for the parts of a session's frame (target §20, "The session frame"): which transcript
// and composer a coding session uses, and the items its header adds. Page-only: its entries carry components. The
// coding app's rule over it is `session-parts.ts`'s; what renders inside any transcript (entry renderers, tool cards)
// is the transcript plugin's own extension points, never this registry's.

import { type ConversationKey, defineRegistry } from "@earendil-works/p4/v1";
import type { TranscriptProps } from "@earendil-works/p4/v1/web";
import type { ComponentType } from "react";

/** One contributed part of a coding session's frame, by slot: its transcript, its composer, or a header item. */
export type CodingSessionPart =
	| { readonly slot: "transcript"; readonly id: string; readonly Transcript: ComponentType<TranscriptProps> }
	| {
			readonly slot: "composer";
			readonly id: string;
			readonly Composer: ComponentType<{ readonly session: string; readonly conversation: ConversationKey }>;
	  }
	| { readonly slot: "header"; readonly id: string; readonly Item: ComponentType<{ readonly session: string }> };

/** Every plugin's session parts, in Chord's table order (by plugin name). */
export const CodingSessionParts = defineRegistry<readonly CodingSessionPart[], readonly CodingSessionPart[]>(
	"coding.session-parts",
	{ version: 1 },
);
