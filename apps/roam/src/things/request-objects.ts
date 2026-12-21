// A person's Inbox and individual requests, and a worker's session-scoped request status.

import {
	allow,
	type Ctx,
	constant,
	deny,
	type FacetHost,
	forbidden,
	isChordError,
	type JsonValue,
	type PiRoamPrincipal,
	type SessionId,
	type Static,
	type TickName,
} from "@earendil-works/pi-roam/v1";
import { callerKey, SessionAccess } from "@earendil-works/pi-roam/v1/server";
import { AccessHandles, ThingInterfaces, ThingKinds, ThingsStore } from "./contract.server.ts";
import { NO_WORKSPACE, sourceKey } from "./contract.ts";
import { inboxRevision } from "./inbox-revision.ts";
import { messages } from "./messages.ts";
import {
	Request,
	RequestInbox,
	type RequestView,
	SessionRequests,
	SessionRequestWrites,
	type StoredRequestPage,
	type StoredRequestView,
} from "./request-contract.ts";
import { Question } from "./request-question.ts";
import { thingRequestKinds } from "./request-thing.ts";

const NOT_GIVEN = messages.message("notGiven");
const DENIED = deny("things: the request is not given to this caller", NOT_GIVEN);

/** Serves each request view under the caller's authenticated person or session. */
export function serveRequestObjects(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		Request,
		({ request }, principal, _admitted, self) => {
			if (principal.kind !== "person") throw forbidden("things: only people hold requests", { message: NOT_GIVEN });
			const { person } = principal;
			const store = self.get(ThingsStore, {});
			return {
				read: async ({ at }, ctx) => {
					const view = await projectRequest(
						await store.readRequest({ request, person, ...(at === undefined ? {} : { at }) }, ctx),
						(session) => mayReadTranscript(session, principal, ctx),
					);
					if (at !== undefined) {
						const origin = view.conversation;
						if (origin?.session !== at.session || origin.key !== at.conversation || origin.entry !== at.entry)
							throw forbidden("things: the request card is not given to this caller", { message: NOT_GIVEN });
					}
					return view;
				},
				answer: ({ answer }, ctx) => store.answerRequest({ request, person, answer }, ctx),
				decline: ({ why }, ctx) =>
					store.declineRequest({ request, person, ...(why === undefined ? {} : { why }) }, ctx),
				withdraw: (_args, ctx) => store.withdrawRequest({ request, person }, ctx),
			};
		},
		{
			accepts: { 1: { methods: { read: { args: (old) => old } } } },
			admit: ({ request }, principal, self) => {
				if (principal.kind !== "person") return constant(DENIED);
				const { person } = principal;
				const asker = sourceKey({ kind: "person", person });
				const store = self.get(ThingsStore, {});
				const heads = self.liveQuery(store.requestHeads.one, { request }, { first: 1 });
				const members = self.liveQuery(store.requestRecipients.one, { request, person }, { first: 1 });
				const access = self.registry(AccessHandles);
				return self.derive([heads, members, access, store.requestAccessRevision], ([head, member, handle]) => {
					const row = head.rows[0];
					const eligible = member.rows[0];
					if (row === undefined || eligible === undefined) return DENIED;
					const granted: TickName<typeof Request>[] = ["view"];
					if (eligible && handle?.mayRespondToRequest(row, person)) granted.push("respond");
					if (row.byKey === asker) granted.push("ask");
					return allow({ granted });
				});
			},
		},
	);
	host.serve(
		RequestInbox,
		(_params, principal, _admitted, self) => {
			if (principal.kind !== "person") throw forbidden("things: only people hold the Inbox", { message: NOT_GIVEN });
			const { person } = principal;
			const store = self.get(ThingsStore, {});
			const latest = self.liveQuery(store.inboxChanges.latest, { person }, { first: 1 });
			return {
				revision: self.derive(
					[latest, store.requestDeletions, store.requestAccessRevision],
					([page, deleted, access]) => inboxRevision(page.rows[0], deleted, access),
				),
				count: (_args, ctx) => store.inboxCount({ person }, ctx),
				page: async (args, ctx) => projectPage(await store.inboxPage({ ...args, person }, ctx), principal, ctx),
				actionablePage: async (args, ctx) =>
					projectPage(await store.inboxActionablePage({ ...args, person }, ctx), principal, ctx),
			};
		},
		{ accepts: { 1: {} }, admit: (_params, principal) => constant(principal.kind === "person" ? allow({}) : DENIED) },
	);
	host.serve(
		SessionRequests,
		({ session }, _principal, _admitted, self) => {
			const store = self.get(ThingsStore, {});
			const kinds = self.registry(ThingKinds);
			const interfaces = self.registry(ThingInterfaces);
			const targets = thingRequestKinds(
				() => kinds.value,
				() => interfaces.value,
			);
			return {
				page: (page, ctx) => store.sessionRequestPage({ session, page }, ctx),
				read: ({ request }, ctx) => store.readSessionRequest({ session, request }, ctx),
				// Chord schemas are JSON Schema objects.
				requestSchema: async ({ kind }) => targets.target(kind).schema as Record<string, JsonValue>,
			};
		},
		{ accepts: { 1: {} }, admit: admitSessionWorker },
	);
	host.serve(
		SessionRequestWrites,
		(_params, principal, _admitted, self) => {
			if (principal.kind !== "worker")
				throw forbidden("things: only workers raise as agents", { message: NOT_GIVEN });
			const { session } = principal;
			const store = self.get(ThingsStore, {});
			return {
				// The harness binds the invocation inside the worker. Admission binds only the session.
				raise: (ask, ctx) => store.raiseSessionRequest({ session, ask }, ctx),
				withdraw: ({ request }, ctx) => store.withdrawSessionRequest({ session, request }, ctx),
			};
		},
		{
			// Version 1 raises Questions at the default workspace, the worker's own session.
			accepts: { 1: { methods: { raise: { args: (ask) => ({ ...ask, type: Question.name }) } } } },
			admit: admitSessionWorker,
		},
	);
}

function admitSessionWorker({ session }: { session: SessionId }, principal: PiRoamPrincipal) {
	return constant(
		session !== NO_WORKSPACE && principal.kind === "worker" && principal.session === session ? allow({}) : DENIED,
	);
}

async function projectPage(
	{ rows, ...page }: Static<typeof StoredRequestPage>,
	principal: PiRoamPrincipal,
	ctx: Ctx<PiRoamPrincipal>,
) {
	const bySession = new Map<SessionId, Promise<boolean>>();
	const mayRead = (session: SessionId) => {
		let reading = bySession.get(session);
		if (reading === undefined) {
			reading = mayReadTranscript(session, principal, ctx);
			bySession.set(session, reading);
		}
		return reading;
	};
	return { ...page, rows: await Promise.all(rows.map((row) => projectRequest(row, mayRead))) };
}

async function projectRequest(
	{ askingSession, conversation, ...view }: StoredRequestView,
	mayRead: (session: SessionId) => Promise<boolean>,
): Promise<RequestView> {
	if (askingSession !== undefined && !(await mayRead(askingSession))) return { ...view, asker: "Agent" };
	return conversation === undefined ? view : { ...view, conversation };
}

async function mayReadTranscript(
	session: SessionId,
	principal: PiRoamPrincipal,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<boolean> {
	try {
		const { answer } = await ctx.get(
			SessionAccess,
			{ session, callerKey: callerKey(principal) },
			{ readyTimeout: 1_000 },
		);
		const held = await answer.watch(ctx);
		try {
			return held.value?.ticks.includes("read") === true;
		} finally {
			await held.stop();
		}
	} catch (error) {
		if (isChordError(error, "unavailable") || isChordError(error, "not_ready") || isChordError(error, "forbidden"))
			return false;
		throw error;
	}
}
