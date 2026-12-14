// Composer mentions on page stand-ins (`mentions/test/web.test.tsx`), the world `mentions-world.ts` makes in a browser:
// Anna in Team, Leo beside her, a session "Deploy fix" in Team with its agent, a card in Team; the mentions plugin's
// and the providers' real page facets, the mention probes' (`test/plugins/mention-probe`, `-2`, `mention-kind`), under
// their folders' names so the groups take the plugin order they take there. Served for the composer's sources: the
// session's people (`ShareList`), the places Anna has a role in (`RolePlaces`), the session's models (none unless a
// case gives them, `sessionModels`); and a people list that fails, for the sources' own cases.

import {
	allow,
	type Context,
	constant,
	ordered,
	type PersonId,
	partyKey,
	RolePlaceRow,
	RolePlaces,
	ShareRow,
	sessionOf,
} from "@earendil-works/p4/v1";
import { ListedProvider, SessionModels } from "@earendil-works/p4/v1/providers";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { ids, type Viewport } from "@earendil-works/p4/v1/testing";
import {
	type PageStandIns,
	type PageStandInsOptions,
	pageStandIns,
	type StandIn,
	type StandInThing,
	standInRows,
} from "@earendil-works/p4/v1/testing/page";
import { Place } from "../src/api/v1/testing/places/contract.ts";
import { ShareList } from "../src/things/lists.ts";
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
		inherited: null,
		whenPrivate: null,
		opens: true,
		owner: false,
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

/** The people list's order: by party, as the things layer keys it. */
const People = ordered(ShareRow, { key: ["partyKey"] });

/** The places list's order: by workspace. */
const Places = ordered(RolePlaceRow, { key: ["workspace"] });

/** The composer's sources' lists: the session's people and agents, Anna's places. */
function served(): StandIn[] {
	const people = standInRows("mention-people", People, [person(ANNA, "Anna"), person(LEO, "Leo"), AGENTS]);
	const places = standInRows("mention-places", Places, [
		{ workspace: TEAM, kind: Place.name, name: "Team", role: "editor", path: [{ workspace: PI, name: "Root" }] },
	]);
	return [
		people,
		places,
		{
			serve: (host) => {
				host.serve(
					ShareList,
					(_params, _principal, _admitted, self) => ({ list: people.list(self, "list").value }),
					{
						admit: () => constant(allow({})),
					},
				);
				host.serve(
					RolePlaces,
					(_params, _principal, _admitted, self) => ({ list: places.list(self, "list").value }),
					{
						admit: () => constant(allow({})),
					},
				);
			},
		},
	];
}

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
				}),
				{ admit: () => constant(allow({})) },
			);
		},
	};
}

/** The session's people list, failing: its factory throws (`plugins/mentions/test/sources.test.tsx`). */
export const FAILING_PEOPLE: StandIn = {
	serve: (host) =>
		host.serve(
			ShareList,
			() => {
				throw new Error("the people list broke");
			},
			{ admit: () => constant(allow({})) },
		),
};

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
						things: [
							{ thing: CARD, kind: CardKind.name, name: "Card", ticks: ["read"] },
							...(adds.teamThings ?? []),
						],
						children: [
							{
								workspace: SESSION_PLACE,
								kind: SessionWorkspace.name,
								name: "Deploy fix",
								things: adds.sessionThings ?? [],
							},
						],
					},
				],
			},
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
			serve: [...served(), adds.sessionModels ?? noModels(), ...(adds.serve ?? [])],
			viewport,
			...options,
		},
		context,
	);
}

/** Where the session's composer writes. */
export const WHERE = { workspace: SESSION_PLACE, session: SESSION } as const;

/** The composer's draft key of the session's main conversation, and the key it is stored under for Anna. */
export const DRAFT = `${SESSION}/1`;
export const draftKey = (name: string) => `pi.transcript.composer:${ANNA}:${name}`;
