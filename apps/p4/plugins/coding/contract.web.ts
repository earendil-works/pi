// The coding app's own registry for the parts of a session's frame (target §20, "The session frame"): which transcript
// and composer a coding session uses, and the items its header adds. Page-only: its entries carry components. The
// coding app's rule over it is `session-parts.ts`'s; what renders inside any transcript (entry renderers, tool cards)
// is the transcript plugin's own extension points, never this registry's.

import type { SessionId } from "@earendil-works/p4/v1";
import type { SessionComposerProps, TranscriptProps } from "@earendil-works/p4/v1/web";
import type { ComponentType } from "react";
import { codingPlugin } from "./plugin.ts";

/** One contributed part of a coding session's frame, by slot: its transcript, its composer, or a header item. */
export type CodingSessionPart =
	| { readonly slot: "transcript"; readonly part: string; readonly Transcript: ComponentType<TranscriptProps> }
	| { readonly slot: "composer"; readonly part: string; readonly Composer: ComponentType<SessionComposerProps> }
	| { readonly slot: "header"; readonly part: string; readonly Item: ComponentType<{ readonly session: SessionId }> };

/** Every plugin's session parts, in Chord's table order (by plugin name). */
export const CodingSessionParts = codingPlugin.registry<readonly CodingSessionPart[], readonly CodingSessionPart[]>(
	"session-parts",
	{ version: 1 },
);
