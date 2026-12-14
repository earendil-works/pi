// The transcript's page tests' world on page stand-ins (the browser's probe page, `test/plugins/transcript-probe`): Pi
// > Team > the sessions a case names, each with its agent thing (the main conversation, idle, no model; its methods
// answered by the case) and the reader's ticks on it, seen by Anna; their conversations written as Durable would
// (`test/conversation-stand-in.ts`, the probe's writes); the probe's page facet (its page at `/probe?session=…`: the
// transcript above the composer, a card for its tool, a renderer for its entry kind) beside the transcript's and the
// mentions plugin's real page facets; the transcript's scroller sized, so it draws its rows; the models a session gets
// served, none offered.

import {
	allow,
	type Context,
	constant,
	ordered,
	type PersonId,
	partyKey,
	type ShareRow,
	sessionOf,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import type { ExpandedMention } from "@earendil-works/p4/v1/harness";
import { ListedProvider, type ProviderId, SessionModels } from "@earendil-works/p4/v1/providers";
import {
	AgentKind,
	ConversationInfo,
	ConversationSetting,
	type SendPart,
	SessionWorkspace,
} from "@earendil-works/p4/v1/sessions";
import { ids, ROOT_CONVERSATION, type Viewport } from "@earendil-works/p4/v1/testing";
import {
	type PageStandIns,
	type PageStandInsOptions,
	pageStandIns,
	type StandIn,
	type StandInAnswers,
	type StandInPlace,
	type StandInValue,
	standIn,
	standInRows,
	standInValue,
} from "@earendil-works/p4/v1/testing/page";
import { useRegistry } from "@earendil-works/p4/v1/web";
import { PageRoot } from "@earendil-works/p4/v1/web/kit";
import {
	type ConversationStandIn,
	type ConversationTick,
	conversationStandIn,
} from "../../../test/conversation-stand-in.ts";
import probeWeb from "../../../test/plugins/transcript-probe/web.tsx";

export const PI = ids.workspace("pi");
export const TEAM = ids.workspace("team");

/** The reader: Anna. */
export const ANNA = ids.person("anna");

/** The reader as an input's author: their messages are the reader's own. */
export const READER = { kind: "person", person: ANNA, name: "Anna" } as const;

/** A person with a role in a session, as its Share lists them (the transcript's sender lines read their names). */
export function party(person: PersonId, name: string): ShareRow {
	const of = { kind: "person", person } as const;
	return {
		partyKey: partyKey(of),
		party: of,
		name,
		unnamed: false,
		role: "editor",
		extras: [],
		from: null,
		by: { kind: "system", as: "maker" },
		set: "editor",
		rowHere: true,
		inherited: null,
		whenPrivate: null,
		opens: true,
		owner: false,
	};
}

/**
 * A session of the world: its id, name, the people its Share lists, and its conversations: made for the reader's
 * `ticks`, or an earlier world's (`conversations`: a page loaded again, which leaves them to that world).
 */
export type TranscriptSession = {
	readonly session: WorkspaceId;
	readonly name: string;
	readonly people?: readonly ShareRow[];
	readonly ticks?: readonly ConversationTick[];
	readonly conversations?: ConversationStandIn;
};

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

/** Session `session`'s agent thing. */
export function agentOf(session: WorkspaceId) {
	return ids.thing(`agent-${session}`, AgentKind);
}

/** The main conversation, idle, no model or location. */
const CONVERSATIONS = standInRows("conversations", ordered(ConversationInfo, { key: ["conversation"] }), [
	{
		conversation: ROOT_CONVERSATION,
		name: "main",
		model: null,
		location: null,
		run: { kind: "idle" },
		lastActivityAt: ids.epochMs(1),
	},
]);
const SETTINGS = standInRows("settings", ordered(ConversationSetting, { key: ["conversation"] }), []);

/** Every session's agent thing: the main conversation, no model or location; its methods answered by the case. */
const AGENTS: readonly StandIn[] = [
	CONVERSATIONS,
	SETTINGS,
	standIn(AgentKind, ({ self, answer }) => ({
		conversations: CONVERSATIONS.list(self, "conversations").value,
		archivedConversations: CONVERSATIONS.list(self, "archivedConversations").value,
		settings: SETTINGS.list(self, "settings").value,
		model: constant(null),
		location: constant(null),
		main: constant(ROOT_CONVERSATION),
		setModel: (args, ctx) => answer("setModel", args, ctx),
		moveLocation: (args, ctx) => answer("moveLocation", args, ctx),
		setCompaction: (args, ctx) => answer("setCompaction", args, ctx),
		setMain: (args, ctx) => answer("setMain", args, ctx),
		addAgent: (args, ctx) => answer("addAgent", args, ctx),
		setTools: (args, ctx) => answer("setTools", args, ctx),
		archiveAgent: (args, ctx) => answer("archiveAgent", args, ctx),
	})),
];

/**
 * The models a session gets: the providers `providers` holds (by default none: the composer's "no model"), none listed;
 * its calls recorded and answered by the case.
 */
export function sessionModels(providers: StandInValue<ProviderId[]> = standInValue<ProviderId[]>([])): StandIn {
	const listed = standInRows("listed", ordered(ListedProvider, { key: ["provider"] }), []);
	return {
		serve: (host, calls) => {
			listed.serve(host);
			host.serve(
				SessionModels,
				(params, _principal, _admitted, self) => ({
					complete: constant(true),
					providers: providers.watch(self),
					listed: listed.list(self, "listed").value,
					definition: (args, ctx) =>
						calls.answer({ contract: SessionModels.name, params, method: "definition", args }, ctx),
					list: (args, ctx) => calls.answer({ contract: SessionModels.name, params, method: "list", args }, ctx),
				}),
				{ admit: () => constant(allow({})) },
			);
		},
	};
}

/** The page's root, as the page draws it: the probe's page. */
function Root() {
	const Page = useRegistry(PageRoot);
	return Page === undefined ? null : <Page />;
}

/** A transcript world: the page, each session's conversations by id. */
export type TranscriptWorld = {
	readonly page: PageStandIns;
	readonly conversations: ReadonlyMap<WorkspaceId, ConversationStandIn>;
	/** Draws the probe's page (a case sets up what must see its first render first: a gate, an observer). */
	show(): void;
	/** Closes the page, then the conversations it made. */
	close(context: Context): Promise<void>;
};

/**
 * The probe's page at `query` (`?session=…`, its own options) on the world of `sessions`, at `viewport`, drawn by
 * `show`. The sessions' conversations are made before the page starts, so a case writes them first or live.
 */
export async function transcriptWorld(
	options: {
		readonly sessions: readonly TranscriptSession[];
		readonly query: string;
		readonly viewport?: Viewport;
		readonly answers?: StandInAnswers;
		readonly builtIns?: readonly string[];
		/** Test plugins' page facets beside the probe's, each under its folder's name (the plugin order). */
		readonly facets?: NonNullable<PageStandInsOptions["facets"]>;
		readonly serve?: readonly StandIn[];
		/** What `localStorage` holds when the page starts (a page loaded again: the last one's). */
		readonly storage?: Readonly<Record<string, string>>;
	},
	context: Context,
): Promise<TranscriptWorld> {
	const conversations = new Map<WorkspaceId, ConversationStandIn>();
	// The conversations this world made, closed with it.
	const made: ConversationStandIn[] = [];
	try {
		for (const { session, ticks, conversations: given } of options.sessions) {
			const each = given ?? (await conversationStandIn(sessionOf(session), context, ticks));
			if (given === undefined) made.push(each);
			conversations.set(session, each);
		}
		const tree: StandInPlace = {
			workspace: PI,
			kind: ids.kind("pi.things.pi"),
			name: "Root",
			children: [
				{
					workspace: TEAM,
					kind: ids.kind("pi.test-places.place"),
					name: "Team",
					makes: [SessionWorkspace.name],
					children: options.sessions.map(({ session, name, people }) => ({
						workspace: session,
						kind: SessionWorkspace.name,
						name,
						...(people === undefined ? {} : { people }),
						things: [
							{
								thing: agentOf(session),
								kind: AgentKind.name,
								name: "Agents",
								fixed: true,
								ticks: ["read", "send", "stop", "configure", "archive"],
							},
						],
					})),
				},
			],
		};
		const page = await pageStandIns(
			{
				as: { person: ANNA, name: "Anna" },
				tree,
				serve: [
					...AGENTS,
					sessionModels(),
					...[...conversations.values()].map(({ standIn }) => standIn),
					...(options.serve ?? []),
				],
				facets: [{ name: "transcript-probe", facet: probeWeb }, ...(options.facets ?? [])],
				// The preferences plugin's for the registry of views the transcript contributes to.
				builtIns: ["transcript", "mentions", "preferences", ...(options.builtIns ?? [])],
				// The transcript's list, sized: it draws its rows (jsdom lays nothing out).
				sizes: [{ selector: "[data-transcript-scroller]", height: 800, width: 600 }],
				address: `/probe${options.query}`,
				...(options.viewport === undefined ? {} : { viewport: options.viewport }),
				...(options.answers === undefined ? {} : { answers: options.answers }),
				...(options.storage === undefined ? {} : { storage: options.storage }),
			},
			context,
		);
		return {
			page,
			conversations,
			show: () => page.render(<Root />),
			close: async (ctx) => {
				try {
					await page.close(ctx);
				} finally {
					for (const each of made) await each.close(ctx);
				}
			},
		};
	} catch (error) {
		for (const each of made) await each.close(context);
		throw error;
	}
}
