// Requests as a component test's page meets them (`RequestInbox`, the transcript's cards), made in the test process: asked
// by a plugin, a person or a session's agents, and answered or declined by someone else than the page's person.

import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
	BACKGROUND_CONTEXT as context,
	type JsonValue,
	type PersonId,
	Request,
	type RequestId,
	type Rung,
	type SessionId,
	SessionRequestWrites,
	type Source,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { caseServer, ids, ROOT_CONVERSATION } from "@earendil-works/pi-roam/v1/testing";
import { eventually } from "./until.ts";

const PLUGIN: Source = { kind: "plugin", plugin: ids.plugin("pi.testing") };

/** What is asked: a registered type's name, its input and why. */
type Ask = { readonly type: string; readonly input: JsonValue; readonly why?: string };

/** Asks at `workspace` as server code, for a plugin unless `by` says who; answers the request. */
export async function asked({
	why = "Review the changes.",
	by = PLUGIN,
	...ask
}: Ask & {
	readonly workspace: WorkspaceId;
	readonly by?: Source;
	readonly to?: PersonId[];
	readonly lasts?: number;
}): Promise<RequestId> {
	const { request } = await caseServer().host.root(
		async (ctx) => (await ctx.get(Things, {})).raise({ ...ask, why, by }, ctx),
		context,
	);
	return request;
}

/** Where a request's card is in its session's transcript, as strings: what a link to it names. */
export type Card = { readonly request: RequestId; readonly conversation: string; readonly entry: string };

/**
 * Asks as `session`'s agents do, from its main conversation unless told, at the session unless `workspace` says; answers
 * once its card is in the transcript, as `reader` reads it.
 */
export async function askedIn(
	session: SessionId,
	reader: PersonId,
	{
		why = "Review the changes.",
		conversation = ROOT_CONVERSATION,
		...ask
	}: Ask & { readonly workspace?: WorkspaceId; readonly conversation?: string },
): Promise<Card> {
	const { host } = caseServer();
	const { request } = await host.root(
		async (ctx) =>
			(await ctx.get(SessionRequestWrites, { session })).raise(
				{ ...ask, why, origin: { conversation, toolCall: "ask" }, invocation: String(++invocations) },
				ctx,
			),
		context,
		{ principal: { kind: "worker", session } },
	);
	return host.root(
		async (ctx) => {
			const view = withTicks(await ctx.get(Request, { request }), "view");
			if (view === undefined) throw new Error(`${reader} may not read what ${session} asked`);
			return eventually(async () => {
				const { conversation } = await view.read({}, ctx);
				if (conversation?.entry === undefined) throw new Error("no card in the transcript yet");
				return { request, conversation: conversation.key, entry: conversation.entry };
			});
		},
		context,
		{ principal: { kind: "person", person: reader, name: "" } },
	);
}
let invocations = 0;

/**
 * Makes `request`, a settled one, the Role request of a store from before elevations, resolved with `answer`: none is
 * raised any more, so only its stored row can be written.
 */
export async function asOldRoleRequest(
	request: RequestId,
	answer: { readonly workspace: WorkspaceId; readonly role: Rung },
): Promise<void> {
	const db = new DatabaseSync(join(caseServer().dataDir, "server", "store.sqlite"));
	try {
		const { changes } = db
			.prepare(
				`UPDATE "pi.things.store:pi.things.requests" SET type = 'pi.things.role', input = ?,
					outcome = json_set(outcome, '$.result', json(?), '$.answers[0].answer', json(?)) WHERE request = ? AND closedAt > 0`,
			)
			.run(JSON.stringify({ role: answer.role }), JSON.stringify(answer), JSON.stringify(answer), request);
		if (changes !== 1) throw new Error(`${request} is not settled`);
	} finally {
		db.close();
	}
}

/** `person`'s answer to `request`, given on another device. */
export async function answers(person: PersonId, request: RequestId, answer: JsonValue): Promise<void> {
	await replies(person, request, answer);
}

/** `person`'s decline of `request`, on another device. */
export async function declines(person: PersonId, request: RequestId): Promise<void> {
	await replies(person, request, undefined);
}

/** Answers `request` as `person`, or declines it without an `answer`. */
async function replies(person: PersonId, request: RequestId, answer: JsonValue | undefined): Promise<void> {
	await caseServer().host.root(
		async (ctx) => {
			const respond = withTicks(await ctx.get(Request, { request }), "respond");
			if (respond === undefined) throw new Error(`${person} may not answer ${request}`);
			await (answer === undefined ? respond.decline({}, ctx) : respond.answer({ answer }, ctx));
		},
		context,
		{ principal: { kind: "person", person, name: "" } },
	);
}
