// Composer mentions in a component test's page on its real server (what `mentions-world.ts` is for the page tests): Anna,
// an Editor in Team, Leo beside her, a session "Deploy fix" in Team with its agent, a card in Team; the mentions plugin's
// and the providers' page facets and the mention probes' (`test/plugins/mention-probe`, `-2`, `mention-kind`), under their
// folders' names so the groups take the plugin order they take on a Pi's page. The session's models are those of the
// providers a case makes: none unless it does.
//
// A test file using it names the probes that have a server half: `// roam-test: plugins test/plugins/mention-probe
// test/plugins/mention-kind`.

import {
	type PersonId,
	type PiRoamPrincipal,
	type PluginFacet,
	type SessionId,
	sessionOf,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import type { ComponentPage, ComponentPageOptions } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { CardKind } from "./plugins/mention-kind/contract.ts";
import mentionKind from "./plugins/mention-kind/web.tsx";
import mentionProbe from "./plugins/mention-probe/web.tsx";
import mentionProbe2 from "./plugins/mention-probe-2/web.tsx";
import { type Tree, worldPage } from "./world-page.tsx";

/** The world of a case. */
export type MentionsPlace = {
	readonly page: ComponentPage;
	/** Where the session's composer writes: its workspace and session. */
	readonly where: { readonly workspace: WorkspaceId; readonly session: SessionId };
	/** The composer's draft key of the session's main conversation. */
	readonly draft: string;
	readonly leo: PersonId;
	readonly card: ThingId;
};

const PROBES: readonly PluginFacet<PiRoamPrincipal>[] = [
	{ name: "mention-kind", facet: mentionKind },
	{ name: "mention-probe", facet: mentionProbe },
	{ name: "mention-probe-2", facet: mentionProbe2 },
];

/**
 * The page of a case, nothing drawn yet: `tree` makes its own rows in `session`'s world before it opens; `stored`, the
 * draft its storage keeps for the session's composer; `probes: false` leaves out the mention probes (their groups answer
 * every query), `builtIns` load beside the composer's.
 */
export async function mentionsPage<T extends object>(
	{
		stored,
		probes = true,
		builtIns = [],
		facets = [],
		...options
	}: Omit<ComponentPageOptions, "address"> & { readonly stored?: unknown; readonly probes?: boolean } = {},
	tree: (at: Tree & { readonly session: WorkspaceId }) => Promise<T> = async () => ({}) as T,
): Promise<T & MentionsPlace> {
	const { page, rows, ...world } = await worldPage(
		{
			...options,
			builtIns: ["things", "preferences", "transcript", "mentions", "providers", ...builtIns],
			facets: [...(probes ? PROBES : []), ...facets],
		},
		async (at) => {
			const leo = await at.someone("Leo", "editor");
			const card = await at.thing(CardKind, "Card");
			const session = await at.place("Deploy fix", at.team, SessionWorkspace);
			const where = { workspace: session, session: sessionOf(session) };
			const draft = `${where.session}/1`;
			if (stored !== undefined) storeDraft(at.person, draft, stored);
			return { rows: await tree({ ...at, session }), where, draft, leo, card };
		},
	);
	return { ...rows, ...world, page };
}

/** Keeps `draft` in the page's storage as `person`'s draft `name`: the transcript's stored page slot `draft`. */
export function storeDraft(person: PersonId, name: string, draft: unknown): void {
	const record = JSON.stringify({ version: 1, lastUse: 1, value: draft, evict: "last" });
	localStorage.setItem(`pi.page-slot:${person}:pi.transcript.draft:${person}:${name}`, record);
}

/** The composer's field. */
export const field = () => document.querySelector<HTMLElement>("[data-message]")!;

/**
 * Writes `text` at the field's caret in one input (focusing it first if it isn't), as an input method or a paste as plain
 * text does: no key events, so no list answers a prefix of it on the way.
 */
export async function write(page: ComponentPage, text: string): Promise<void> {
	if (document.activeElement !== field()) await page.user.click(field());
	if (!document.execCommand("insertText", false, text)) throw new Error(`the field took no ${text}`);
}

/** Picks suggestion `label` by a press, once the list answers the current query. */
export async function pick(page: ComponentPage, label: string): Promise<void> {
	const item = `[data-suggestions]:not([data-stale]) [data-suggestion=${JSON.stringify(label)}]`;
	const found = await waitFor(() => {
		const offered = document.querySelector<HTMLElement>(item);
		if (offered === null) throw new Error(`${label} isn't offered`);
		return offered;
	});
	await page.user.click(found);
}
