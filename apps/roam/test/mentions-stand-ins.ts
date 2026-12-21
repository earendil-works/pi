// Composer mentions on page stand-ins (`mentions/test/web.stand-ins.test.tsx`), the world `mentions-world.ts` makes in a browser:
// Anna in Team, Leo beside her, a session "Deploy fix" in Team with its agent, a card in Team; the mentions plugin's
// and the providers' real page facets, the mention probes' (`test/plugins/mention-probe`, `-2`, `mention-kind`), under
// their folders' names so the groups take the plugin order they take there. Seeded for the composer's sources: Team's
// and the session's people (`ShareList`), Anna's own role in Team (`RolePlaces`: Team and the session below it); served:
// the session's models (none unless a case gives them, `sessionModels`).

import {
	allow,
	type Context,
	constant,
	ordered,
	type PersonId,
	partyKey,
	type ShareRow,
	sessionOf,
} from "@earendil-works/pi-roam/v1";
import { ListedProvider, SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import {
	type PageStandIns,
	type PageStandInsOptions,
	pageStandIns,
	type StandIn,
	type StandInThing,
	standInRows,
} from "@earendil-works/pi-roam/v1/testing/page";
import { Place } from "../src/api/v1/testing/places/contract.ts";
import { Pi } from "../src/things/workspace.ts";
import { CardKind } from "./plugins/mention-kind/contract.ts";
import mentionKind from "./plugins/mention-kind/web.tsx";
import mentionProbe from "./plugins/mention-probe/web.tsx";
import mentionProbe2 from "./plugins/mention-probe-2/web.tsx";

/** The world's ids. */
export const PI = ids.workspace("pi");
export const TEAM = ids.workspace("team");
export const SESSION_PLACE = ids.workspace("deploy-fix");
export const SESSION = sessionOf(SESSION_PLACE);
export const ANNA = ids.person("anna");
export const LEO = ids.person("leo");
export const CARD = ids.thing("card", CardKind);

/** A person with a role as a Share row lists them. */
function person(person: PersonId, name: string): ShareRow {
	const party = { kind: "person", person } as const;
	return {
		partyKey: partyKey(party),
		party,
		name,
		unnamed: false,
		role: "editor",
		extras: [],
		from: TEAM,
		by: { kind: "system", as: "maker" },
		set: "editor",
		rowHere: false,
		opens: true,
		extrasHere: [],
		owner: false,
		elevation: null,
	};
}

/** The session's agents as a Share row lists them. */
const AGENTS: ShareRow = {
	...person(ANNA, ""),
	partyKey: partyKey({ kind: "agent", session: SESSION }),
	party: { kind: "agent", session: SESSION },
	name: "",
	unnamed: true,
};

/** The session's models when a case gives none: no provider. */
function noModels(): StandIn {
	const listed = standInRows("listed", ordered(ListedProvider, { key: ["provider"], order: ["at"] }), []);
	return {
		serve: (host, calls) => {
			listed.serve(host);
			host.serve(
				SessionModels,
				(params, _principal, _admitted, self) => ({
					providers: constant([]),
					listed: listed.list(self, "listed").value,
					complete: constant(true),
					definition: (args, ctx) =>
						calls.answer({ contract: SessionModels.name, params, method: "definition", args }, ctx),
					list: (args, ctx) => calls.answer({ contract: SessionModels.name, params, method: "list", args }, ctx),
					typed: (args, ctx) => calls.answer({ contract: SessionModels.name, params, method: "typed", args }, ctx),
				}),
				{ admit: () => constant(allow({})) },
			);
		},
	};
}

/**
 * What a plugin's composer cases add to the world: built-ins whose page facets load beside the composer's (a mention
 * type's plugin), things at Pi (This device), in Team (its Session defaults) and in the session (its agent thing), and
 * the stand-ins they serve;
 * `probes: false` leaves out the mention probes (their groups answer every query).
 */
export type MentionsWorldAdds = {
	readonly builtIns?: readonly string[];
	readonly facets?: NonNullable<PageStandInsOptions["facets"]>;
	readonly piThings?: readonly StandInThing[];
	readonly teamThings?: readonly StandInThing[];
	readonly sessionThings?: readonly StandInThing[];
	readonly serve?: readonly StandIn[];
	/** The session's models (`SessionModels` and what it names), by default none. */
	readonly sessionModels?: StandIn;
	readonly probes?: false;
};

/** The page of a case: Anna in the session's composer place, at `viewport`, with `options` and `adds` added. */
export function mentionsStandIns(
	viewport: Viewport,
	context: Context,
	options: Pick<PageStandInsOptions, "storage" | "answers"> = {},
	adds: MentionsWorldAdds = {},
): Promise<PageStandIns> {
	return pageStandIns(
		{
			as: { person: ANNA, name: "Anna" },
			tree: {
				workspace: PI,
				kind: Pi.name,
				name: "Root",
				things: adds.piThings ?? [],
				children: [
					{
						workspace: TEAM,
						kind: Place.name,
						name: "Team",
						// Anna's own role: the places list's (`RolePlaces`) row, and the session's below it.
						role: "editor",
						people: [person(ANNA, "Anna"), person(LEO, "Leo")],
						things: [
							{ thing: CARD, kind: CardKind.name, name: "Card", ticks: ["read"] },
							...(adds.teamThings ?? []),
						],
						children: [
							{
								workspace: SESSION_PLACE,
								kind: SessionWorkspace.name,
								name: "Deploy fix",
								people: [person(ANNA, "Anna"), person(LEO, "Leo"), AGENTS],
								things: adds.sessionThings ?? [],
							},
						],
					},
				],
			},
			// Team's kind as the server views it: the places a mention names are of the workspace kinds that hold places.
			workspaceKinds: [Place],
			builtIns: ["things", "preferences", "transcript", "mentions", "providers", ...(adds.builtIns ?? [])],
			facets: [
				...(adds.probes === false
					? []
					: [
							{ name: "mention-kind", facet: mentionKind },
							{ name: "mention-probe", facet: mentionProbe },
							{ name: "mention-probe-2", facet: mentionProbe2 },
						]),
				...(adds.facets ?? []),
			],
			serve: [adds.sessionModels ?? noModels(), ...(adds.serve ?? [])],
			viewport,
			...options,
		},
		context,
	);
}

/** Where the session's composer writes. */
export const WHERE = { workspace: SESSION_PLACE, session: SESSION } as const;

/** The composer's draft key of the session's main conversation. */
export const DRAFT = `${SESSION}/1`;

/** Anna's draft `name` stored as `draft`: the page's storage as the transcript's stored page slot `draft` keeps it. */
export function storedDraft(name: string, draft: unknown): Readonly<Record<string, string>> {
	const record = JSON.stringify({ version: 1, lastUse: 1, value: draft, evict: "last" });
	return { [`pi.page-slot:${ANNA}:pi.transcript.draft:${ANNA}:${name}`]: record };
}
