// The transcript probe's page in Chromium: Pi > Team > a session with its own agent and conversation. The case writes
// through the worker's TranscriptProbe (test/plugins/transcript-probe) or `written` (test/plugins/transcript-answer).
// Open before drawing: a case can put the first entry in the conversation, or hold the page's first frames back.

import { BACKGROUND_CONTEXT, type SessionId, sessionOf } from "@earendil-works/pi-roam/v1";
import type { ExpandedMention } from "@earendil-works/pi-roam/v1/harness";
import { type SendPart, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import type { ComponentPageOptions } from "@earendil-works/pi-roam/v1/testing/component";
import { useRegistry } from "@earendil-works/pi-roam/v1/web";
import { PageRoot } from "@earendil-works/pi-roam/v1/web/kit";
import type { ReactNode } from "react";
import { TranscriptProbe } from "../../../test/plugins/transcript-probe/contract.ts";
import probeWeb from "../../../test/plugins/transcript-probe/web.tsx";
import { type Tree, worldPage } from "../../../test/world-page.tsx";

/** A session in Team and the probe's page on it, drawn by `show`. The case makes its own rows in `tree`. */
export async function transcriptPage<T extends object>(
	{ name, facets = [], builtIns = [], ...options }: Omit<ComponentPageOptions, "address"> & { readonly name: string },
	tree: (world: Tree, session: SessionId) => Promise<T>,
) {
	const { page, session, made } = await worldPage(
		{
			as: "owner",
			...options,
			builtIns: ["transcript", "mentions", "preferences", ...builtIns],
			facets: [{ name: "transcript-probe", facet: probeWeb }, ...facets],
		},
		async (world) => {
			const session = sessionOf(await world.place(name, world.team, SessionWorkspace));
			return { session, made: await tree(world, session), address: `/probe?session=${session}` };
		},
	);
	return {
		...made,
		page,
		session,
		reader: { kind: "person", person: page.person, name: page.name } as const,
		probe: () => page.host.get(TranscriptProbe, { session }, BACKGROUND_CONTEXT),
		show: (beside?: ReactNode) =>
			page.render(
				<>
					<Root />
					{beside}
				</>,
			),
	};
}

/**
 * A message's said text and its mentions as the harness places a send of `parts` (the sessions plugin's worker: each
 * mention's words `@<label>` at its place), each expanded to nothing: what `writes.input` takes for a message sent
 * with mentions.
 */
export function sent(parts: readonly SendPart[]): { readonly text: string; readonly mentions: ExpandedMention[] } {
	let text = "";
	const mentions: ExpandedMention[] = [];
	for (const part of parts) {
		if (typeof part === "string") {
			text += part;
			continue;
		}
		const words = `@${part.label}`;
		const { type, subject, label } = part;
		mentions.push({
			mention: { type, subject, label, at: text.length, end: text.length + words.length, outcome: "expanded" },
			content: [],
		});
		text += words;
	}
	return { text, mentions };
}

/** The page's root, as the page draws it: the probe's page. */
function Root() {
	const Page = useRegistry(PageRoot);
	return Page === undefined ? null : <Page />;
}
