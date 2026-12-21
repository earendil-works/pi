// Requests and their per-person Inbox on the Things store's transaction line.

import type { JsonValue } from "@earendil-works/chord/json";
import {
	and,
	type ColumnsOf,
	type Context,
	checkValue,
	type EpochMs,
	epochNow,
	epochPlus,
	eq,
	forbidden,
	gt,
	inArray,
	invalid,
	isNull,
	type KindName,
	lt,
	NO_TIME,
	not,
	obj,
	type PartyKey,
	type PersonId,
	type PiRoamPrincipal,
	query,
	type RowOf,
	reportError,
	type SessionId,
	type Static,
	type StoreSelf,
	sessionOf,
	type Table,
	type TableItem,
	type ThingId,
	type Tx,
	uuidv7,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import type { Asks } from "./access-rules.ts";
import { type Checks, shareCheck } from "./checks.ts";
import type { RegisteredKind } from "./contract.server.ts";
import { NO_PERSON, NO_WORKSPACE, type Party, sourceKey } from "./contract.ts";
import { type ElevationWrites, elevationRefusal } from "./elevations.ts";
import type { ListReads } from "./list-rows.ts";
import { messages } from "./messages.ts";
import { AskRole, RoleRequestAnswer } from "./request-builtins.ts";
import {
	publicRequestOutcome,
	QuestionAnswer,
	type RaisedRequest,
	type RequestAnswer,
	type RequestEntryReference,
	type RequestHead,
	type RequestId,
	RequestInboxFields,
	type RequestOrigin,
	type RequestOutcome,
	type RequestReadAt,
	ServerRequestFields,
	type SessionRequestDelivery,
	type SessionRequestDeliveryResult,
	type SessionRequestPage,
	type SessionRequestPageArgs,
	type SessionRequestRaise,
	type SessionRequestReceipt,
	type SessionRequestRow,
	type StoredRequestPage,
	type StoredRequestView,
	type ThingRequestTarget,
} from "./request-contract.ts";
import type { RequestDeadline } from "./request-deadlines.ts";
import type { RequestDeliveries } from "./request-delivery.ts";
import {
	AskElevation,
	ElevationAnswer,
	ElevationInput,
	ElevationWhy,
	elevationAskPath,
	elevationGrantPath,
} from "./request-elevation.ts";
import { Question } from "./request-question.ts";
import type { RequestDecision, RequestResponse, RequestTally } from "./request-rules.ts";
import {
	ElevationApprovals,
	RequestAddressees,
	RequestConversations,
	type RequestForms,
	Requests,
	RoleRequestInvocations,
} from "./request-tables.ts";
import { ThingRequestAnswer, ThingRequestForm, type thingRequestKinds } from "./request-thing.ts";
import { ThingRequest } from "./request-thing-input.ts";
import type { RequestType } from "./request-type.ts";
import { roleAt, type WalkRows, type WalkStep } from "./role-at.ts";
import { type Rung, reaches } from "./rungs.ts";

type RequestRow = RowOf<ColumnsOf<typeof Requests>>;
type Recipient = RowOf<ColumnsOf<typeof RequestAddressees>>;
type InterpretedRequest = {
	readonly input: RequestRow["input"];
	readonly rule: RequestRow["rule"];
	readonly description: string;
	readonly answers?: ReadonlyMap<PersonId, RequestAnswer["answer"]>;
};
const InboxArgs = obj(RequestInboxFields);
type InboxArgs = Static<typeof InboxArgs>;
type InboxCursor = Omit<InboxArgs, "closed">;
type AnswerTurn =
	| { readonly kind: "recorded"; readonly outcome: RequestOutcome | null }
	| { readonly kind: "make"; readonly workspace: WorkspaceId; readonly answer: ThingRequestAnswer };
const RaiseArgs = obj(ServerRequestFields);
type RaiseArgs = Static<typeof RaiseArgs>;

/** The key every pending elevation ask of a session at a place shares: one ask open there at a time. */
const ELEVATION_KEY = "admin";

/** Requests and their recipient policy, read and changed at the turn of one transaction. */
export class RequestStore {
	readonly #rows;
	readonly #addressees;
	readonly #roleInvocations;
	readonly #approvals;
	readonly #conversations;
	readonly #forms;
	readonly #reads;
	readonly #types;
	readonly #deliveries;
	readonly #grants;
	readonly #thingKinds;

	constructor(
		self: StoreSelf<PiRoamPrincipal>,
		forms: Table<ColumnsOf<typeof RequestForms>, readonly ["type"]>,
		reads: () => ListReads,
		types: () => ReadonlyMap<string, TableItem<RequestType>>,
		deliveries: RequestDeliveries,
		grants: { readonly checks: Checks; readonly elevations: ElevationWrites },
		thingKinds: ReturnType<typeof thingRequestKinds>,
	) {
		this.#rows = self.table(Requests);
		this.#addressees = self.table(RequestAddressees);
		this.#roleInvocations = self.table(RoleRequestInvocations);
		this.#approvals = self.table(ElevationApprovals);
		this.#conversations = self.table(RequestConversations);
		this.#forms = forms;
		this.#reads = reads;
		this.#types = types;
		this.#deliveries = deliveries;
		this.#grants = grants;
		this.#thingKinds = thingKinds;
	}

	/** Raises as a person or trusted server; the built-in elevation and Make types need a worker, Role none any more. */
	async raise(tx: Tx, args: RaiseArgs): Promise<RaisedRequest> {
		if (args.type === AskRole.name || args.type === AskElevation.name) throw requestNotGiven();
		if (args.type === ThingRequestForm.name) throw unavailableType();
		return this.#raise(tx, args);
	}

	/** Freezes recipients and any worker origin in the same commit. */
	async #raise(
		tx: Tx,
		{ workspace, by, key, why, ...args }: RaiseArgs,
		origin?: RequestOrigin,
		inputOf?: () => Promise<RaiseArgs["input"]>,
	): Promise<RaisedRequest> {
		const reads = this.#reads();
		const path = reads.rules.walkOf(workspace);
		if (path === undefined || path.length === 0)
			throw invalid("args", "The workspace is unavailable.", {
				message: messages.message("requestPlaceUnavailable"),
			});
		if (by.kind === "person" && reads.c.persons.get({ person: by.person }) === undefined)
			throw invalid("args", `things: the asker ${by.person} is no longer a person here`, {
				message: messages.message("requestAskerUnavailable"),
			});
		// A session's agents ask only while it is live: one archived or removed has no work, and a request asked from a
		// removed session would outlive the removal meant to take it.
		if (by.kind === "agent" && (reads.rules.walkOf(by.session)?.length ?? 0) === 0)
			throw invalid("args", `things: the asking session ${by.session} is unavailable`, {
				message: messages.message("requestSessionUnavailable"),
			});
		const type = this.#declaration(args.type);
		const recorded = await tx.get(this.#forms, { type: args.type });
		if (type === undefined || !requestFormAllows(type, recorded)) throw unavailableType();
		if ((type.raisedBy === "people" && by.kind !== "person") || (type.raisedBy === "agents" && by.kind !== "agent"))
			throw forbidden(`things: this source may not raise ${type.name}`, { message: messages.message("notGiven") });
		const lasts = args.lasts ?? type.lasts;
		if (lasts > type.lasts)
			throw invalid("args", "The request lifetime exceeds the type's limit.", {
				message: messages.message("requestLifetime"),
			});
		const byKey = sourceKey(by);
		if (key !== undefined) {
			const keyed = query(Requests).where((r) =>
				and(eq(r.byKey, byKey), eq(r.type, type.name), eq(r.key, key), eq(r.workspace, workspace)),
			);
			const matching = (type === AskElevation ? keyed.where((r) => eq(r.closedAt, NO_TIME)) : keyed).orderBy(
				(r) => r.request,
				"desc",
			);
			for await (const existing of tx.rows(this.#rows, matching)) {
				if (type === AskElevation && by.kind === "agent" && origin?.toolCall !== undefined) {
					const at = epochNow();
					if (existing.expiresAt <= at) {
						// Close the old ask and start its replacement together, even if the deadline loop hasn't run.
						const members = await this.#members(tx, existing.request);
						await this.#record(tx, existing, members, {
							request: existing.request,
							at,
							kind: "expired",
							answers: [],
						});
						break;
					}
					await this.#joinConversation(tx, existing.request, by.session, origin.conversation, origin.toolCall);
					if (existing.origin === undefined) {
						// A pending ask from before delivery first acquires an anchor on a new invocation.
						const revision = uuidv7();
						tx.update(this.#rows, { request: existing.request }, { origin, revision });
						tx.updateWhere(this.#addressees, (r) => eq(r.request, existing.request), { revision });
					}
				} else if (type !== ThingRequestForm && (existing.origin !== undefined || type === Question)) {
					// A worker key carries the conversation and call even on a pre-delivery row without an origin.
					// Keep Question's original matching rule; a retry of another type's old row does not place a card.
					if (
						existing.origin?.conversation !== origin?.conversation ||
						existing.origin?.toolCall !== origin?.toolCall
					)
						continue;
				}
				return { request: existing.request, status: existing.outcome ?? "open" };
			}
		}
		// Freeze Make's kind/interface category only on a new raise, not on an invocation retry.
		const target = type === ThingRequestForm ? this.#makeTarget(args.input) : undefined;
		// `inputOf`: an input read only for a new ask (an elevation's renewal), never for one a retry joins.
		const input = type.inputAt(target ?? (inputOf === undefined ? args.input : await inputOf()));
		const rule = type.ruleFor(input);
		const electorate = target === undefined ? undefined : this.#thingKinds.choices(target);
		const recipients = recipientsOf(reads, workspace, path, type.atLeast, args.to, electorate);
		if (recipients.length === 0)
			throw invalid("args", "Nobody may answer this request.", { message: messages.message("requestNobody") });
		if (rule.kind === "quorum" && rule.needs > recipients.length)
			throw invalid("args", "The quorum exceeds the number of addressees.", {
				message: messages.message("requestQuorum"),
			});
		// The id is also the Inbox's newest-first order.
		const request = uuidv7() as RequestId;
		const raisedAt = epochNow();
		const session = by.kind === "agent" ? by.session : NO_WORKSPACE;
		if (recorded?.version !== type.version)
			tx.put(this.#forms, { type: type.name, version: type.version, fingerprint: type.fingerprint });
		tx.put(this.#rows, {
			request,
			workspace,
			type: type.name,
			version: type.version,
			input,
			why,
			by,
			byKey,
			key: key ?? "",
			...(origin === undefined ? {} : { origin }),
			rule,
			atLeast: type.atLeast,
			tally: type.tally,
			session,
			attentionAt: by.kind === "agent" ? session : workspace,
			raisedAt,
			expiresAt: epochPlus(raisedAt, lasts),
			closedAt: NO_TIME,
			outcome: null,
			revision: request,
			// Decided now: the type may be gone, or changed, when the request settles.
			notice: type.notice !== false,
		});
		for (const person of recipients)
			tx.put(this.#addressees, { request, person, eligible: true, closed: false, reply: null, revision: request });
		if (by.kind === "agent" && origin?.toolCall !== undefined) {
			if (type === Question)
				this.#deliveries.start(tx, by.session, {
					kind: "raised",
					request,
					conversation: origin.conversation,
					toolCall: origin.toolCall,
				});
			else await this.#joinConversation(tx, request, by.session, origin.conversation, origin.toolCall);
		}
		if (by.kind === "person" && !recipients.includes(by.person))
			tx.put(this.#addressees, {
				request,
				person: by.person,
				eligible: false,
				closed: false,
				reply: null,
				revision: request,
			});
		return { request, status: "open" };
	}

	/** All worker raises share the store's declaration, electorate, retry and persistence machinery. */
	async raiseSession(
		tx: Tx,
		session: SessionId,
		{ origin, invocation, workspace = session, ...ask }: Static<typeof SessionRequestRaise>,
	): Promise<SessionRequestReceipt> {
		const declared = this.#declaration(ask.type);
		if (declared?.workerRaise !== true) throw unavailableType();
		const by = { kind: "agent", session } as const;
		const retryKey = `worker-ask:${origin.conversation}:${invocation}:${origin.toolCall}`;
		if (ask.type === AskRole.name)
			throw invalid("args", "things: a role is no longer asked for: ask for an elevation (Admin) instead");
		if (ask.type !== AskElevation.name) {
			// A type without notice wakes the task that raised it (a gate's parked call) when it settles: its invocation.
			const parked = declared.notice === false ? { ...origin, task: invocation } : origin;
			const receipt = await this.#raise(tx, { ...ask, workspace, by, key: retryKey }, parked);
			return { request: receipt.request, status: receipt.status === "open" ? "open" : receipt.status.kind };
		}
		if (ask.to !== undefined) throw invalid("args", "things: an elevation is answered by the workspace's Admins");
		if (checkValue(ElevationWhy, ask.why) !== undefined)
			throw invalid("args", "things: an elevation ask needs a reason of 1 to 500 characters");
		// The invocation's receipt (Admin: what an elevation gives): an exact retry reads the request it raised or
		// joined, approved since or not, never a new ask.
		const invocationKey = { session, workspace, role: "admin", invocation: retryKey } as const;
		const match = await tx.get(this.#roleInvocations, invocationKey);
		if (match !== undefined) {
			const { request, status } = await this.readSession(tx, session, match.request);
			return { request, status };
		}
		const check = (asks: Asks) => elevationAskPath(asks, by, workspace);
		check(this.#reads().rules);
		this.#grants.checks.put(tx, { structure: check });
		// Any new invocation, from any conversation, joins the one pending at the place (`#raise`'s match).
		const receipt = await this.#raise(tx, { ...ask, workspace, by, key: ELEVATION_KEY }, origin, () =>
			this.#elevationInput(tx, session),
		);
		// Each invocation its own receipt, also one joining a request another invocation raised.
		tx.put(this.#roleInvocations, { ...invocationKey, request: receipt.request });
		return { request: receipt.request, status: receipt.status === "open" ? "open" : receipt.status.kind };
	}

	/**
	 * A new elevation ask's input as the store writes it (`ElevationInput`): a renewal when the session's agents had an
	 * elevation ask approved before, however long ago and wherever, with its place and how long it was given for (their
	 * last approval, one keyed read: `ElevationApprovals`). A declined or expired ask leaves the approval before it.
	 */
	async #elevationInput(tx: Tx, session: SessionId): Promise<ElevationInput> {
		const last = await tx.get(this.#approvals, { session });
		return last === undefined ? {} : { renewal: { lasted: last.lasted, workspace: last.workspace } };
	}

	async #joinConversation(tx: Tx, request: RequestId, session: SessionId, conversation: string, toolCall: string) {
		const at = { request, conversation };
		if ((await tx.get(this.#conversations, at)) !== undefined) return;
		// Different invocations in one conversation keep the first call's placement, including after a retry.
		tx.put(this.#conversations, { ...at, toolCall, card: "pending" });
		this.#deliveries.start(tx, session, { ...at, kind: "card", toolCall });
	}

	/** Resolves a worker's Make target using the server's registry, never a caller-supplied category. */
	#makeTarget(input: RaiseArgs["input"]): Static<typeof ThingRequestForm.input> {
		const error = checkValue(ThingRequest.input, input);
		if (error !== undefined) throw invalid("args", `Invalid Make request at ${error}`);
		const { kind, prefill } = input as Static<typeof ThingRequest.input>;
		const { category, schema } = this.#thingKinds.target(kind);
		if (prefill === undefined) return { kind, category };
		const problem = checkValue(schema, prefill);
		if (problem !== undefined) throw invalid("args", `Invalid prefill for ${kind} at ${problem}`);
		return { kind, category, prefill };
	}

	/** The indexed keys a Request admission follows, the newest change to a person's Inbox, and a request's outcome. */
	queries(self: StoreSelf<PiRoamPrincipal>) {
		return {
			inboxChanges: self.queries(
				this.#addressees,
				{ map: ({ revision }) => revision, reads: ["revision"] },
				{
					latest: ({ person }: { person: PersonId }) =>
						query(RequestAddressees)
							.where((r) => eq(r.person, person))
							.orderBy((r) => r.revision, "desc"),
				},
			),
			requestRecipients: self.queries(
				this.#addressees,
				{ map: ({ eligible }) => eligible, reads: ["eligible"] },
				{
					one: ({ request, person }: { request: RequestId; person: PersonId }) =>
						query(RequestAddressees).where((r) => and(eq(r.request, request), eq(r.person, person))),
				},
			),
			requestHeads: self.queries(
				this.#rows,
				{ map: requestHeadOf, reads: ["workspace", "byKey", "atLeast", "type", "input", "version"] },
				{ one: ({ request }: { request: RequestId }) => query(Requests).where((r) => eq(r.request, request)) },
			),
			requestOutcomes: self.queries(
				this.#rows,
				{ map: ({ outcome }) => outcome, reads: ["outcome"] },
				{ one: ({ request }: { request: RequestId }) => query(Requests).where((r) => eq(r.request, request)) },
			),
		};
	}

	/** One Inbox member's view of a request, using the same redaction as the Inbox page. */
	async read(tx: Tx, request: RequestId, person: PersonId, at?: RequestReadAt): Promise<StoredRequestView> {
		const member = await tx.get(this.#addressees, { request, person });
		const row = member === undefined ? undefined : await tx.get(this.#rows, { request });
		if (row === undefined || member === undefined) throw requestNotGiven();
		const view = await this.#view(tx, row, member, at);
		if (view === undefined) throw requestNotGiven();
		return view;
	}

	/** One request raised by this session, with the same status as in its history. */
	async readSession(tx: Tx, session: SessionId, request: RequestId): Promise<SessionRequestRow> {
		const row = await tx.get(this.#rows, { request });
		if (row?.by.kind !== "agent" || row.by.session !== session) throw requestNotGiven();
		return sessionRequestStatus(row);
	}

	/** Open requests by raise order and closed requests by settlement order, using the session index. */
	async pageSession(
		tx: Tx,
		session: SessionId,
		{ closed, after, limit }: Static<typeof SessionRequestPageArgs>,
	): Promise<Static<typeof SessionRequestPage>> {
		const scoped = query(Requests).where((r) => eq(r.session, session));
		// Chord appends the request key to the closed order and carries both values in its cursor.
		const ordered = closed
			? scoped.where((r) => gt(r.closedAt, NO_TIME)).orderBy((r) => r.closedAt, "desc")
			: scoped.where((r) => eq(r.closedAt, NO_TIME)).orderBy((r) => r.request, "desc");
		const { items, next } = await tx.page(this.#rows, ordered, limit, after === undefined ? {} : { after });
		return { rows: items.map(sessionRequestStatus), ...(next === undefined ? {} : { next }) };
	}

	/** Records an ordinary answer, or validates a Make answer before any kind hooks prepare it. */
	async answer(tx: Tx, request: RequestId, person: PersonId, answer: unknown): Promise<AnswerTurn> {
		const { row, at } = await this.#openForResponse(tx, request, person);
		if (row.type !== ThingRequestForm.name)
			return { kind: "recorded", outcome: await this.#respond(tx, row, at, { kind: "answer", person, answer }) };
		const problem = checkValue(ThingRequestAnswer, answer);
		if (problem !== undefined) throw invalid("args", `things: invalid Make answer at ${problem}`);
		// This branch has checked the internal Make answer against its wire schema.
		const choice = answer as ThingRequestAnswer;
		this.#checkThingChoice(row, choice.kind);
		return { kind: "make", workspace: row.workspace, answer: choice };
	}

	/** Settles only in the same transaction that writes the new thing. A losing Make throws and retires its preparation. */
	async completeThing(tx: Tx, request: RequestId, person: PersonId, choice: ThingRequestAnswer, thing: ThingId) {
		const { row, at } = await this.#openForResponse(tx, request, person);
		this.#checkThingChoice(row, choice.kind);
		const members = await this.#members(tx, request);
		tx.check(() => {
			// The kind registry and the clock can change while the write is still being staged.
			if (row.expiresAt <= epochNow()) throw expiredRequest();
			this.#checkThingChoice(row, choice.kind);
		});
		const value = { kind: choice.kind, name: choice.name };
		const name = this.#reads().c.persons.get({ person })?.name ?? "Person";
		const outcome = {
			request,
			at,
			kind: "resolved",
			result: { thing },
			answers: [{ person, name, at, answer: value }],
		} satisfies Extract<RequestOutcome, { kind: "resolved" }>;
		tx.update(
			this.#addressees,
			{ request, person },
			{ reply: { kind: "answer", value, version: ThingRequestForm.version }, respondedAt: at },
		);
		await this.#record(tx, row, members, outcome);
		return outcome;
	}

	/** Replaces an eligible person's decline and applies the frozen rule in the same commit. */
	async decline(tx: Tx, request: RequestId, person: PersonId, why?: string): Promise<RequestOutcome | null> {
		const { row, at } = await this.#openForResponse(tx, request, person);
		if (row.type === ThingRequestForm.name) {
			const head = requestHeadOf(row);
			tx.check(() => {
				if (row.expiresAt <= epochNow()) throw expiredRequest();
				if (!this.mayRespond(head, person)) throw requestNotGiven();
			});
		}
		return this.#respond(tx, row, at, { kind: "decline", person, ...(why === undefined ? {} : { why }) });
	}

	async #openForResponse(tx: Tx, request: RequestId, person: PersonId) {
		const row = await tx.get(this.#rows, { request });
		const member = await tx.get(this.#addressees, { request, person });
		if (row === undefined || member?.eligible !== true || !this.mayRespond(requestHeadOf(row), person))
			throw requestNotGiven();
		const at = epochNow();
		if (row.outcome !== null)
			throw invalid("args", "This request is already settled.", { message: messages.message("requestSettled") });
		if (row.expiresAt <= at) throw expiredRequest();
		return { row, at };
	}

	#checkThingChoice(row: RequestRow, kind: KindName): void {
		if (row.type !== ThingRequestForm.name || !this.#thingKinds.matches(thingTargetOf(row), kind))
			throw invalid("args", `things: ${kind} does not match the requested thing kind or interface`);
	}

	/** Applies the live authority rule shared by admission, Inbox and response writes. */
	mayRespond(head: RequestHead, person: PersonId, reads = this.#reads()): boolean {
		if (head.make === undefined) return mayAnswer(reads, head, person);
		return canMakeAny(reads, head.workspace, person, this.#thingKinds.choices(head.make));
	}

	async #respond(
		tx: Tx,
		row: RequestRow,
		at: EpochMs,
		response: RequestResponse<unknown>,
	): Promise<RequestOutcome | null> {
		const { request } = row;
		const { person } = response;
		const type = await this.#type(tx, row.type);
		if (type === undefined) throw unavailableType();
		const input = type.inputAt(row.input, row.version);
		let reply: NonNullable<Recipient["reply"]>;
		if (response.kind === "answer") {
			const value = type.answerAt(response.answer);
			type.validateAnswer(input, value);
			reply = { kind: "answer", value, version: type.version };
		} else {
			reply = { kind: "decline", ...(response.why === undefined ? {} : { why: response.why }) };
		}
		const members = (await this.#members(tx, request)).map((item) =>
			item.person === person ? { ...item, reply, respondedAt: at } : item,
		);
		const tally = tallyOf(row, members, type, false);
		const decision = decideRequest(type, row, input, tally);
		const outcome = decision === undefined ? null : outcomeOf(request, at, decision, members, tally, this.#reads());
		if (type === AskElevation && row.by.kind === "agent") {
			// The built-in declaration's answerAt checked this value against its answer schema.
			const grant = reply.kind === "answer" ? (reply.value as ElevationAnswer) : undefined;
			await this.#respondToElevation(tx, row, row.by, person, grant);
		}
		tx.update(this.#addressees, { request, person }, { reply, respondedAt: at });
		await this.#record(tx, row, members, outcome);
		return outcome;
	}

	/**
	 * Checks an elevation's answer at the commit (the answerer still an Admin addressee, the ask not expired; for a grant
	 * Share at the chosen place, which is the asked one or one between it and the session, and an end still ahead) and
	 * writes the grant: the agents' elevation there, given by the answerer through this request.
	 */
	async #respondToElevation(
		tx: Tx,
		row: RequestRow,
		agents: Extract<Party, { kind: "agent" }>,
		person: PersonId,
		grant: ElevationAnswer | undefined,
	): Promise<void> {
		const caller = { kind: "person", person } as const;
		this.#grants.checks.put(tx, {
			structure: (asks) => {
				if (!mayAnswer({ rules: asks }, row, person)) throw requestNotGiven();
				const now = epochNow();
				if (row.expiresAt <= now) throw expiredRequest();
				if (grant === undefined) return;
				// Implied today (an Admin of the asked place holds Share at and below it), but who grants must hold Share
				// where they grant whatever the asked place's Admins are (target §11, "Elevations").
				const share = shareCheck({ workspace: grant.workspace }, caller);
				if (!share.allowed(asks)) throw share.refusal();
				elevationGrantPath(asks, agents, row.workspace, grant.workspace);
				elevationRefusal(asks.reads, agents, grant.until, now);
			},
		});
		if (grant === undefined) return;
		await this.#grants.elevations.put(tx, {
			at: grant.workspace,
			party: agents,
			by: caller,
			until: grant.until,
			request: row.request,
		});
		// What the session's next ask renews (`#elevationInput`).
		const lasted = grant.until === NO_TIME ? 0 : Math.max(0, grant.until - epochNow());
		tx.put(this.#approvals, { session: agents.session, request: row.request, workspace: grant.workspace, lasted });
	}

	/**
	 * Workspace `workspace`, cleared by its removal: the requests living in it and those its agents asked (if it is a
	 * session), with their recipients, conversations and invocations, and what it renewed. A request stays until then
	 * (no retention): its cards and Inbox history keep reading it. Whether a request was deleted (the Inbox's revision
	 * then moves: a deleted row need not have been its newest).
	 */
	async clearWorkspace(tx: Tx, workspace: WorkspaceId): Promise<boolean> {
		const session = sessionOf(workspace);
		tx.delete(this.#approvals, { session });
		// Index by_place and by_session, each in its own order; a request found by both is deleted once.
		const gone = new Set<RequestId>();
		for (const at of [
			query(Requests)
				.where((r) => eq(r.workspace, workspace))
				.orderBy((r) => r.closedAt, "asc"),
			query(Requests)
				.where((r) => eq(r.session, session))
				.orderBy((r) => r.closedAt, "asc"),
		])
			for await (const { request } of tx.rows(this.#rows, at)) gone.add(request);
		for (const request of gone) {
			tx.deleteWhere(this.#addressees, (r) => eq(r.request, request));
			tx.deleteWhere(this.#roleInvocations, (r) => eq(r.request, request));
			tx.deleteWhere(this.#conversations, (r) => eq(r.request, request));
			tx.delete(this.#rows, { request });
		}
		return gone.size > 0;
	}

	/** The person who asked may withdraw an open request, or recover its existing outcome. */
	async withdraw(tx: Tx, request: RequestId, person: PersonId): Promise<RequestOutcome> {
		const row = await tx.get(this.#rows, { request });
		if (row?.by.kind !== "person" || row.by.person !== person) throw requestNotGiven();
		return this.#withdraw(tx, row);
	}

	/** Only the asking session can withdraw its worker requests. */
	async withdrawSession(tx: Tx, session: SessionId, request: RequestId): Promise<SessionRequestReceipt> {
		const row = await tx.get(this.#rows, { request });
		if (row?.by.kind !== "agent" || row.by.session !== session) throw requestNotGiven();
		// Preserve withdrawal of built-ins from before conversation membership was stored.
		const workerRequest =
			row.type === Question.name ||
			(row.origin === undefined
				? row.type === AskRole.name || row.type === AskElevation.name || row.type === ThingRequestForm.name
				: (await tx.get(this.#conversations, { request, conversation: row.origin.conversation })) !== undefined);
		if (!workerRequest) throw requestNotGiven();
		return { request, status: (await this.#withdraw(tx, row)).kind };
	}

	async #withdraw(tx: Tx, row: RequestRow): Promise<RequestOutcome> {
		if (row.outcome !== null) return row.outcome;
		const at = epochNow();
		if (row.expiresAt <= at) throw expiredRequest();
		const { request } = row;
		const outcome: RequestOutcome = { request, at, kind: "closed", why: "withdrawn" };
		await this.#record(tx, row, await this.#members(tx, request), outcome);
		return outcome;
	}

	/**
	 * Makes every open Role ask (replaced by elevations: none is raised any more) due now, so the deadlines' loop expires
	 * it through the ordinary path (its outcome recorded, its agents told). Index `by_deadline`: the open requests, few.
	 */
	retireRoleAsks(tx: Tx): void {
		tx.updateWhere(this.#rows, (r) => and(eq(r.closedAt, NO_TIME), eq(r.type, AskRole.name)), {
			expiresAt: epochNow(),
		});
	}

	/** Reads only the indexed head: the first open deadline. */
	async deadline(tx: Tx): Promise<RequestDeadline | null> {
		const open = query(Requests)
			.where((r) => eq(r.closedAt, NO_TIME))
			.orderBy((r) => r.expiresAt, "asc");
		const {
			items: [expiring],
		} = await tx.page(this.#rows, open, 1);
		return expiring === undefined ? null : { request: expiring.request, at: expiring.expiresAt };
	}

	/** Expires one open request at its deadline, at its write's turn. */
	async applyDeadline(tx: Tx, deadline: RequestDeadline, ctx: Context): Promise<void> {
		const row = await tx.get(this.#rows, { request: deadline.request });
		if (row === undefined) return;
		const at = epochNow();
		if (row.outcome !== null || row.expiresAt > at) return;
		const members = await this.#members(tx, row.request);
		const type = await this.#type(tx, row.type);
		let tally: RequestTally | undefined;
		let decision: RequestDecision | undefined;
		if (type !== undefined) {
			try {
				tally = tallyOf(row, members, type, true);
				if (row.rule.kind === "custom") {
					const input = type.inputAt(row.input, row.version);
					decision = type.decide(input, row.rule, tally);
				}
			} catch (error) {
				reportError(`things: request ${row.request} could not migrate or resolve at expiry`, error, ctx);
			}
		}
		tally ??= tallyOf(row, members, undefined, true);
		const reads = this.#reads();
		const outcome: RequestOutcome =
			decision === undefined
				? { request: row.request, at, kind: "expired", answers: settledAnswers(reads, members, tally) }
				: outcomeOf(row.request, at, decision, members, tally, reads);
		await this.#record(tx, row, members, outcome);
	}

	/** Closes requests of departing places and askers, and removes all departing people from the same electorate. */
	async departing(tx: Tx, workspaces: ReadonlySet<WorkspaceId>, people: readonly PersonId[]): Promise<void> {
		const closings = new Map<RequestId, "place-gone" | "asker-gone">();
		const removals = new Map<RequestId, Set<PersonId>>();
		if (workspaces.size > 0) {
			const places = [...workspaces];
			const at = query(Requests)
				.where((r) => and(inArray(r.workspace, places), eq(r.closedAt, NO_TIME)))
				.orderBy((r) => r.workspace, "asc");
			for await (const { request } of tx.rows(this.#rows, at)) closings.set(request, "place-gone");
			const asking = query(Requests)
				.where((r) => and(inArray(r.session, places), eq(r.closedAt, NO_TIME)))
				.orderBy((r) => r.session, "asc");
			// The asker leaving wins even when the request's place was in the same subtree.
			for await (const { request } of tx.rows(this.#rows, asking)) closings.set(request, "asker-gone");
		}
		for (const person of people) {
			const by = sourceKey({ kind: "person", person });
			const asking = query(Requests).where((r) => and(eq(r.byKey, by), eq(r.closedAt, NO_TIME)));
			for await (const row of tx.rows(this.#rows, asking)) closings.set(row.request, "asker-gone");
			// Follow by_revision across both open and closed rows without sorting by the primary key.
			const memberships = query(RequestAddressees)
				.where((r) => eq(r.person, person))
				.orderBy((r) => r.revision, "asc");
			for await (const { request } of tx.rows(this.#addressees, memberships)) {
				const removed = removals.get(request);
				if (removed === undefined) removals.set(request, new Set([person]));
				else removed.add(person);
			}
		}
		const at = epochNow();
		for (const request of new Set([...closings.keys(), ...removals.keys()])) {
			const removed = removals.get(request);
			const row = await tx.get(this.#rows, { request });
			if (removed !== undefined) for (const person of removed) tx.delete(this.#addressees, { request, person });
			if (row === undefined) continue;
			const members = await this.#members(tx, request);
			const survivors = removed === undefined ? members : members.filter(({ person }) => !removed.has(person));
			const count = members.filter(({ eligible, person }) => eligible && removed?.has(person)).length;
			const omitted = (row.removed ?? 0) + count;
			if (count > 0) tx.update(this.#rows, { request }, { removed: omitted });
			const why = closings.get(request);
			let outcome: RequestOutcome | null = null;
			if (row.outcome !== null) {
				outcome = removed === undefined ? null : forgetResponses(row.outcome, removed);
			} else if (why !== undefined) {
				outcome = { request, at, kind: "closed", why };
			} else if (count > 0 && row.rule.kind !== "first" && row.expiresAt > at) {
				outcome = await this.#afterRemoval(tx, { ...row, removed: omitted }, survivors, at);
			}
			await this.#record(tx, row, survivors, outcome);
		}
	}

	async #afterRemoval(
		tx: Tx,
		row: RequestRow,
		members: readonly Recipient[],
		at: EpochMs,
	): Promise<RequestOutcome | null> {
		const type = await this.#type(tx, row.type);
		if (type === undefined) return null;
		try {
			const input = type.inputAt(row.input, row.version);
			const tally = tallyOf(row, members, type, false);
			const decision = decideRequest(type, row, input, tally);
			return decision === undefined ? null : outcomeOf(row.request, at, decision, members, tally, this.#reads());
		} catch {
			// An unreadable request still loses the removed people, even if it cannot settle from the surviving replies.
			return null;
		}
	}

	/** One page of this person's open or closed requests, newest first. */
	async page(
		tx: Tx,
		person: PersonId,
		{ closed, after, limit }: InboxArgs,
	): Promise<Static<typeof StoredRequestPage>> {
		const recipients = query(RequestAddressees)
			.where((r) =>
				and(eq(r.person, person), eq(r.closed, closed), ...(after === undefined ? [] : [lt(r.request, after)])),
			)
			.orderBy((r) => r.request, "desc");
		const rows: StoredRequestView[] = [];
		for await (const member of tx.rows(this.#addressees, recipients)) {
			const row = await tx.get(this.#rows, { request: member.request });
			if (row === undefined) continue;
			const view = await this.#view(tx, row, member);
			if (view === undefined) continue;
			if (rows.length === limit) return { rows, next: rows.at(-1)!.request };
			rows.push(view);
		}
		return { rows };
	}

	/** Counts unanswered open requests the recipient is still allowed to answer. */
	async count(tx: Tx, person: PersonId): Promise<number> {
		const recipients = query(RequestAddressees).where((r) => and(eq(r.person, person), eq(r.closed, false)));
		const now = epochNow();
		let count = 0;
		for await (const member of tx.rows(this.#addressees, recipients))
			if ((await this.#actionable(tx, member, now)) !== undefined) count++;
		return count;
	}

	/** Walks the open memberships until the page is full and another actionable request, if any, is found. */
	async actionablePage(
		tx: Tx,
		person: PersonId,
		{ after, limit }: InboxCursor,
	): Promise<Static<typeof StoredRequestPage>> {
		const recipients = query(RequestAddressees)
			.where((r) =>
				and(eq(r.person, person), eq(r.closed, false), ...(after === undefined ? [] : [lt(r.request, after)])),
			)
			.orderBy((r) => r.request, "desc");
		const now = epochNow();
		const rows: StoredRequestView[] = [];
		for await (const member of tx.rows(this.#addressees, recipients)) {
			const item = await this.#actionable(tx, member, now);
			if (item === undefined) continue;
			if (rows.length === limit) return { rows, next: rows.at(-1)!.request };
			const { row, type, form } = item;
			const members = (await this.#members(tx, row.request)).filter(({ eligible }) => eligible);
			rows.push(this.#project(row, member, members, type, form, now, await this.#placement(tx, row)));
		}
		return { rows };
	}

	async #actionable(tx: Tx, member: Recipient, now: EpochMs) {
		if (!member.eligible || member.reply !== null) return undefined;
		const row = await tx.get(this.#rows, { request: member.request });
		if (
			row === undefined ||
			row.outcome !== null ||
			row.expiresAt <= now ||
			!this.mayRespond(requestHeadOf(row), member.person)
		)
			return undefined;
		const type = await this.#type(tx, row.type);
		if (type === undefined) return undefined;
		// Every saved reply is stamped in the same write. Only candidates from an older form need their replies checked.
		const form = await interpretRequest(row, type, () =>
			tx.rows(
				this.#addressees,
				query(RequestAddressees).where((r) =>
					and(eq(r.request, row.request), eq(r.eligible, true), not(isNull(r.respondedAt))),
				),
			),
		);
		return form === undefined ? undefined : { row, type, form };
	}

	#declaration(name: string): RequestType | undefined {
		if (name === AskRole.name) return AskRole;
		if (name === AskElevation.name) return AskElevation;
		if (name === ThingRequestForm.name) return ThingRequestForm;
		return this.#types().get(name)?.value;
	}

	async #type(tx: Tx, name: string): Promise<RequestType | undefined> {
		const type = this.#declaration(name);
		if (type === undefined) return undefined;
		return requestFormAllows(type, await tx.get(this.#forms, { type: name })) ? type : undefined;
	}

	async #view(tx: Tx, row: RequestRow, member: Recipient, at?: RequestReadAt): Promise<StoredRequestView | undefined> {
		const { person } = member;
		const requester = row.by.kind === "person" && row.by.person === person;
		if (!member.eligible && !requester && row.outcome?.kind !== "closed") {
			const { rules } = this.#reads();
			if (!rules.presentAt(row.workspace, rules.who({ kind: "person", person }))) return undefined;
		}

		const type = await this.#type(tx, row.type);
		const members = (await this.#members(tx, row.request)).filter(({ eligible }) => eligible);
		const form = await interpretRequest(row, type, () => members);
		return this.#project(row, member, members, type, form, epochNow(), await this.#placement(tx, row, at));
	}

	async #placement(
		tx: Tx,
		row: RequestRow,
		at?: RequestReadAt,
	): Promise<Pick<StoredRequestView, "conversation" | "delivery">> {
		if (row.by.kind !== "agent" || (at !== undefined && at.session !== row.by.session)) return {};
		const key = at?.conversation ?? row.origin?.conversation;
		if (key === undefined) return {};
		const joined =
			row.type === Question.name
				? undefined
				: await tx.get(this.#conversations, { request: row.request, conversation: key });
		// Question and older parked requests stored their exact entry on the request row itself.
		const placement =
			joined ??
			(key === row.origin?.conversation
				? { entry: row.entry, ancestors: row.ancestors, delivery: row.delivery, toolCall: row.origin.toolCall }
				: undefined);
		if (at !== undefined && placement?.entry !== at.entry) return {};
		const toolCall = placement?.toolCall ?? row.origin?.toolCall;
		return {
			conversation: {
				session: row.by.session,
				key,
				...(toolCall === undefined ? {} : { toolCall }),
				...(placement?.entry === undefined ? {} : { entry: placement.entry }),
				...(placement?.ancestors === undefined ? {} : { ancestors: placement.ancestors }),
			},
			...(placement?.delivery === undefined ? {} : { delivery: placement.delivery }),
		};
	}

	#project(
		row: RequestRow,
		member: Recipient,
		members: readonly Recipient[],
		type: RequestType | undefined,
		form: InterpretedRequest | undefined,
		now: EpochMs,
		{ conversation, delivery }: Pick<StoredRequestView, "conversation" | "delivery">,
	): StoredRequestView {
		const { person } = member;
		const reads = this.#reads();
		const who = reads.rules.who({ kind: "person", person });
		const requester = row.by.kind === "person" && row.by.person === person;
		const seesPlace = reads.rules.presentAt(row.workspace, who);
		const available = form !== undefined;
		const answers = answersOf(reads, members, form?.answers);
		const youAnswered = member.reply !== null;
		let publicTally =
			requester ||
			(member.eligible &&
				(row.closedAt !== NO_TIME || row.tally === "always" || (row.tally === "after-answer" && youAnswered)));
		const granted = grantOf(row);
		// An Admin of the asked place need not have Share where another Admin granted the role or elevation.
		if (granted.kind === "unreadable") publicTally = false;
		if (granted.kind === "at")
			publicTally &&= shareCheck({ workspace: granted.workspace }, { kind: "person", person }).allowed(reads.rules);
		const open = row.outcome === null && row.expiresAt > now;
		const outcome =
			row.outcome === null
				? null
				: !publicTally
					? publicRequestOutcome(row.outcome)
					: available && row.version !== type?.version
						? withInterpretedAnswers(row.outcome, answers)
						: row.outcome;
		const own = answers.find(({ person: respondent }) => respondent === person);
		const session = row.by.kind === "agent" ? row.by.session : undefined;
		const sessionLine =
			session !== undefined && reads.rules.presentAt(session, who)
				? reads.c.workspaces.get({ workspace: session })
				: undefined;
		const place = seesPlace
			? (reads.rules.walkOf(row.workspace) ?? [])
					.toReversed()
					.flatMap(({ at }) => {
						const line = reads.c.workspaces.get({ workspace: at as RequestRow["workspace"] });
						return line === undefined || !reads.rules.presentAt(line.workspace, who) ? [] : [line.name];
					})
					.join(" › ") || "Workspace"
			: "Workspace";
		return {
			request: row.request,
			type: row.type,
			workspace: row.workspace,
			place,
			asker:
				row.by.kind === "person"
					? (reads.c.persons.get({ person: row.by.person })?.name ?? "Person")
					: row.by.kind === "agent"
						? sessionLine === undefined
							? "Agent"
							: `${sessionLine.name}'s agent`
						: "Plugin",
			why: row.why,
			input: renewalFor(row, form === undefined ? row.input : form.input, person, reads),
			description: form?.description ?? row.type,
			...(type?.title === undefined ? {} : { title: type.title }),
			...(type?.waiting === undefined ? {} : { waiting: type.waiting }),
			rule: form?.rule ?? row.rule,
			atLeast: row.atLeast,
			raisedAt: row.raisedAt,
			expiresAt: row.expiresAt,
			eligible: members.length + (row.removed ?? 0),
			answered: members.filter(({ reply }) => reply?.kind === "answer").length,
			declined: members.filter(({ reply }) => reply?.kind === "decline").length,
			canAnswer: member.eligible && available && open && this.mayRespond(requestHeadOf(row), person, reads),
			canWithdraw: requester && open,
			outcome,
			...(delivery === undefined ? {} : { delivery }),
			available,
			youAnswered,
			youDeclined: member.reply?.kind === "decline",
			...(own === undefined || member.reply?.kind !== "answer" || (granted.kind !== "none" && !publicTally)
				? {}
				: { yourAnswer: own.answer }),
			...(publicTally ? { answers } : {}),
			...(session === undefined || sessionLine === undefined ? {} : { askingSession: session }),
			...(sessionLine === undefined || conversation === undefined ? {} : { conversation }),
		};
	}

	async #members(tx: Tx, request: RequestId): Promise<Recipient[]> {
		const members: Recipient[] = [];
		for await (const row of tx.rows(
			this.#addressees,
			query(RequestAddressees).where((r) => eq(r.request, request)),
		))
			members.push(row);
		return members;
	}

	/** Rebuilds outstanding placements from their stored origins, before retiring old delivery jobs. */
	async requeueDeliveries(tx: Tx, deliveries: RequestDeliveries): Promise<void> {
		for await (const row of tx.rows(
			this.#rows,
			query(Requests).where((r) => eq(r.type, Question.name)),
		)) {
			const asking = ordinaryOrigin(row);
			if (asking === undefined) continue;
			const { session, ...origin } = asking;
			const { request, outcome } = row;
			if (row.entry === undefined) deliveries.start(tx, session, { ...origin, kind: "raised", request });
			if (row.delivery === "pending" && outcome !== null)
				deliveries.start(tx, session, { ...origin, kind: "settled", request, status: outcome.kind });
		}
		for await (const { request, conversation, toolCall, card, delivery } of tx.rows(
			this.#conversations,
			query(RequestConversations),
		)) {
			if (card !== "pending" && delivery !== "pending") continue;
			const row = await tx.get(this.#rows, { request });
			if (row?.by.kind !== "agent") continue;
			if (card === "pending")
				deliveries.start(tx, row.by.session, { kind: "card", request, conversation, toolCall });
			if (delivery === "pending" && row.outcome !== null)
				deliveries.start(tx, row.by.session, { kind: "notice", request, conversation, status: row.outcome.kind });
		}
	}

	/** Whether a delivery still needs an acknowledgement and its request is retained. */
	async deliveryPending(tx: Tx, delivery: RequestEntryReference): Promise<boolean> {
		const { request, kind, conversation } = delivery;
		if (kind === "card" || kind === "notice") {
			const placement = await tx.get(this.#conversations, { request, conversation });
			return (kind === "card" ? placement?.card : placement?.delivery) === "pending";
		}
		const row = await tx.get(this.#rows, { request });
		return row !== undefined && (kind === "raised" ? row.entry === undefined : row.delivery === "pending");
	}

	/**
	 * Loads the checked Question answer only for a still-pending, retained delivery; a `notice: false` request's notice
	 * is its raising task's wake, with a resolved one's result.
	 */
	async resolveDelivery(tx: Tx, delivery: RequestEntryReference): Promise<SessionRequestDelivery | undefined> {
		if (delivery.kind === "notice") {
			if (!(await this.deliveryPending(tx, delivery))) return undefined;
			const row = await tx.get(this.#rows, { request: delivery.request });
			const task = row?.notice === false ? row.origin?.task : undefined;
			if (task === undefined) return delivery;
			const result = row?.outcome?.kind === "resolved" ? row.outcome.result : undefined;
			return { ...delivery, kind: "wake", task, ...(result === undefined ? {} : { result }) };
		}
		if (delivery.kind !== "settled" || delivery.status !== "resolved")
			return (await this.deliveryPending(tx, delivery)) ? delivery : undefined;
		const row = await tx.get(this.#rows, { request: delivery.request });
		if (row?.type !== Question.name || row.delivery !== "pending" || row.outcome?.kind !== "resolved") return;
		// Question's first-answer rule records the checked answer itself as its immutable result.
		const { result } = row.outcome;
		if (checkValue(QuestionAnswer, result) !== undefined) return delivery;
		return { ...delivery, answer: { text: (result as Static<typeof QuestionAnswer>).text } };
	}

	/** Records a stored request entry's anchor or the settled reply's disposition, independently of one another. */
	async acknowledgeDelivery(
		tx: Tx,
		delivery: RequestEntryReference,
		result: SessionRequestDeliveryResult,
	): Promise<void> {
		if (!(await this.deliveryPending(tx, delivery))) return;
		const { request, kind, conversation } = delivery;
		const revision = uuidv7();
		if (kind === "card") {
			tx.update(
				this.#conversations,
				{ request, conversation },
				result.kind === "gone"
					? { card: "gone" }
					: {
							card: "delivered",
							entry: result.entry,
							...(result.ancestors === undefined ? {} : { ancestors: result.ancestors }),
						},
			);
		} else if (kind === "notice") {
			tx.update(this.#conversations, { request, conversation }, { delivery: result.kind });
		} else if (kind === "raised") {
			if (result.kind === "gone") return;
			tx.update(
				this.#rows,
				{ request },
				{
					entry: result.entry,
					...(result.ancestors === undefined ? {} : { ancestors: result.ancestors }),
					revision,
				},
			);
		} else tx.update(this.#rows, { request }, { delivery: result.kind, revision });
		tx.updateWhere(this.#addressees, (r) => eq(r.request, request), { revision });
	}

	async #record(
		tx: Tx,
		row: RequestRow,
		members: readonly Recipient[],
		outcome: RequestOutcome | null,
	): Promise<void> {
		const { request } = row;
		const revision = uuidv7();
		const asking = outcome !== null && row.outcome === null ? ordinaryOrigin(row) : undefined;
		// A session's departure closes its requests without leaving an input that would run on restore.
		const departing = outcome?.kind === "closed" && outcome.why === "asker-gone";
		const target = departing ? undefined : asking;
		if (
			outcome !== null &&
			row.outcome === null &&
			!departing &&
			row.by.kind === "agent" &&
			row.origin !== undefined &&
			row.type !== Question.name &&
			// Its status entry, as raised; a type without notice starts no turn, but wakes its raising task (`wake`).
			(row.notice || row.origin.task !== undefined)
		) {
			const destinations = query(RequestConversations).where((r) => eq(r.request, request));
			for await (const { conversation } of tx.rows(this.#conversations, destinations)) {
				tx.update(this.#conversations, { request, conversation }, { delivery: "pending" });
				this.#deliveries.start(tx, row.by.session, { kind: "notice", request, conversation, status: outcome.kind });
			}
		}
		if (target !== undefined && outcome !== null) {
			const { session, ...origin } = target;
			this.#deliveries.start(tx, session, { ...origin, kind: "settled", request, status: outcome.kind });
		}
		tx.update(
			this.#rows,
			{ request },
			outcome === null
				? { revision }
				: {
						outcome,
						closedAt: outcome.at,
						revision,
						...(target === undefined ? {} : { delivery: "pending" as const }),
					},
		);
		for (const { person } of members)
			tx.update(this.#addressees, { request, person }, outcome === null ? { revision } : { closed: true, revision });
	}
}

/**
 * An elevation ask's input as `person` reads it: the renewal's place (the last grant's, which its settlement shows only
 * to Share holders there) only where they hold Share, else how long it was given for alone; any other input as it is.
 */
function renewalFor(row: RequestRow, input: JsonValue, person: PersonId, reads: ListReads): JsonValue {
	if (row.type !== AskElevation.name || checkValue(ElevationInput, input) !== undefined) return input;
	// Checked against its schema just above.
	const { renewal } = input as ElevationInput;
	if (renewal?.workspace === undefined) return input;
	if (shareCheck({ workspace: renewal.workspace }, { kind: "person", person }).allowed(reads.rules)) return input;
	return { renewal: { lasted: renewal.lasted } };
}

/** What a request granted, as its outcome's readers see it (`grantOf`). */
type Grant =
	| { readonly kind: "none" }
	| { readonly kind: "at"; readonly workspace: WorkspaceId }
	| { readonly kind: "unreadable" };

/** A grant of no request's but a resolved Role or elevation ask's. */
const NO_GRANT: Grant = { kind: "none" };

/** Its result read as neither's answer: shown to nobody. */
const UNREADABLE: Grant = { kind: "unreadable" };

/**
 * Where a resolved Role or elevation ask granted (`at`: its outcome is shown only to who holds Share there), `none`
 * for any other row, `unreadable` for a result that reads as neither's answer.
 */
function grantOf(row: RequestRow): Grant {
	if (row.outcome?.kind !== "resolved" || (row.type !== AskRole.name && row.type !== AskElevation.name))
		return NO_GRANT;
	const schema = row.type === AskRole.name ? RoleRequestAnswer : ElevationAnswer;
	const { result } = row.outcome;
	// Checked against its type's answer schema first: an old row's result is stored JSON.
	if (checkValue(schema, result) !== undefined) return UNREADABLE;
	return { kind: "at", workspace: (result as { readonly workspace: WorkspaceId }).workspace };
}

/** Ordinary worker Questions have a conversation and call, without a parked task. */
function ordinaryOrigin({ by, origin, type }: RequestRow) {
	return by.kind === "agent" &&
		type === Question.name &&
		origin?.toolCall !== undefined &&
		origin.task === undefined &&
		origin.operation === undefined
		? { session: by.session, conversation: origin.conversation, toolCall: origin.toolCall }
		: undefined;
}

/** The type can follow the last accepted form without a downgrade or an unversioned schema change. */
export function requestFormAllows(type: RequestType, recorded?: RowOf<ColumnsOf<typeof RequestForms>>): boolean {
	if (recorded === undefined || type.version > recorded.version) return true;
	return type.version === recorded.version && type.fingerprint === recorded.fingerprint;
}

function recipientsOf(
	reads: ListReads,
	workspace: WorkspaceId,
	path: readonly WalkStep[],
	atLeast: Rung,
	to: readonly PersonId[] | undefined,
	choices?: readonly RegisteredKind[],
): PersonId[] {
	const candidates = new Set(to);
	const add = (party: Party) => {
		if (party.kind === "person") candidates.add(party.person);
		if (party.kind === "group")
			for (const { person } of reads.c.groupMembers.index("byGroup").get(party.group).values())
				candidates.add(person);
	};
	if (to === undefined) {
		for (const { at } of path) {
			// This walk starts at a workspace, so every step is a workspace.
			for (const { party, source } of reads.c.roles
				.index("here")
				.get(at as WorkspaceId)
				.values()) {
				if (source.kind !== "system" || source.as !== "owner") add(party);
			}
			// An elevation is an Admin row there (target §11, "Elevations").
			for (const { party } of reads.c.elevations
				.index("here")
				.get(at as WorkspaceId)
				.values())
				add(party);
		}
		for (const { person } of reads.c.persons.index("owners").get(1).values()) candidates.add(person);
	}
	const ordinary: PersonId[] = [];
	const fallback: PersonId[] = [];
	for (const person of candidates) {
		const known = reads.c.persons.get({ person });
		if (
			known === undefined ||
			!(choices === undefined
				? mayAnswer(reads, { workspace, atLeast }, person)
				: canMakeAny(reads, workspace, person, choices))
		) {
			if (to !== undefined) throw refusedRecipients();
			continue;
		}
		const ownerFallback =
			known.owner === 1 && !ordinaryRecipientOwner(reads, workspace, path, person, to, atLeast, choices);
		(ownerFallback ? fallback : ordinary).push(person);
	}
	if (ordinary.length > 0 && fallback.length > 0 && to !== undefined) throw refusedRecipients();
	return ordinary.length > 0 ? ordinary : fallback;
}

function ordinaryRecipientOwner(
	reads: ListReads,
	workspace: WorkspaceId,
	path: readonly WalkStep[],
	person: PersonId,
	to: readonly PersonId[] | undefined,
	atLeast: Rung,
	choices: readonly RegisteredKind[] | undefined,
): boolean {
	if (choices === undefined || to !== undefined)
		return ordinaryOwner(reads, path, person, to === undefined ? atLeast : undefined);
	const { rules } = reads;
	const who = rules.who({ kind: "person", person });
	return choices.some(
		({ name, make }) =>
			make !== undefined &&
			rules.makeRefusal(workspace, who, name) === undefined &&
			ordinaryOwner(reads, path, person, make.atLeast.people),
	);
}

function canMakeAny(
	reads: ListReads,
	workspace: WorkspaceId,
	person: PersonId,
	choices: readonly RegisteredKind[],
): boolean {
	const { rules } = reads;
	const who = rules.who({ kind: "person", person });
	return choices.some(({ name }) => rules.makeRefusal(workspace, who, name) === undefined);
}

/** Whether to include an owner on their own or group's role rows, rather than as an owner fallback. */
function ordinaryOwner(
	reads: ListReads,
	path: readonly WalkStep[],
	person: PersonId,
	atLeast: Rung | undefined,
): boolean {
	const { parties } = reads.rules.who({ kind: "person", person });
	if (parties === undefined) return false;
	const rowOf = (at: string, key: string) => {
		// The walk contains workspace ids and only party keys of the recipient are read.
		const row = reads.c.roles.get({ at: at as WorkspaceId, partyKey: key as PartyKey });
		return row?.source.kind === "system" && row.source.as === "owner" ? undefined : row;
	};
	const rows: WalkRows = {
		row: rowOf,
		elevated: reads.rules.elevatedStep,
	};
	// An explicit audience keeps a named owner with a role row or an elevation on the path: their live eligibility was
	// checked already.
	const hasRow = (at: string, key: string) => rowOf(at, key) !== undefined || rows.elevated(at, key);
	if (atLeast === undefined)
		return path.some(({ at }) => hasRow(at, parties.own) || parties.groups.some((group) => hasRow(at, group)));
	// An implicit audience requires an effective grant after dropping the automatic owner row.
	const { role } = roleAt(parties, path, rows);
	return role !== "none" && reaches(role, atLeast);
}

function refusedRecipients() {
	return invalid("args", "One or more recipients may not answer this request.", {
		message: messages.message("requestRecipients"),
	});
}

function requestHeadOf(
	row: Pick<RequestRow, "workspace" | "byKey" | "atLeast" | "type" | "input" | "version">,
): RequestHead {
	const { workspace, byKey, atLeast } = row;
	return { workspace, byKey, atLeast, ...(row.type === ThingRequestForm.name ? { make: thingTargetOf(row) } : {}) };
}

function thingTargetOf(row: Pick<RequestRow, "input" | "version">): ThingRequestTarget {
	// The built-in schema checks the stored request at its version.
	const { kind, category } = ThingRequestForm.inputAt(row.input, row.version) as ThingRequestTarget;
	return { kind, category };
}

function requestNotGiven() {
	return forbidden("things: the request is not given to this caller", { message: messages.message("notGiven") });
}

/** Selects only status and dates. The kind of a closed outcome is safe to show by itself. */
function sessionRequestStatus({ request, type, outcome, raisedAt, expiresAt }: RequestRow): SessionRequestRow {
	return {
		request,
		type,
		status: outcome?.kind ?? "open",
		raisedAt,
		expiresAt,
		...(outcome === null ? {} : { closedAt: outcome.at }),
	};
}

function unavailableType() {
	return invalid("args", "The request type is unavailable.", { message: messages.message("requestTypeUnavailable") });
}

function expiredRequest() {
	return invalid("args", "This request has expired.", { message: messages.message("requestExpired") });
}

/** Whether a frozen rung is still held by a person at the workspace. */
export function mayAnswer(
	{ rules }: { readonly rules: Pick<Asks, "roleAt" | "who"> },
	row: Pick<RequestRow, "workspace" | "atLeast">,
	person: PersonId,
): boolean {
	const role = rules.roleAt(rules.who({ kind: "person", person }), row.workspace).role;
	return role !== "none" && reaches(role, row.atLeast);
}

function tallyOf(
	row: RequestRow,
	members: readonly Recipient[],
	type: RequestType | undefined,
	expired: boolean,
): RequestTally {
	const addressees: PersonId[] = [];
	const responses: RequestResponse[] = [];
	for (const { person, eligible, reply } of members) {
		if (!eligible) continue;
		addressees.push(person);
		if (reply?.kind === "answer")
			responses.push({
				kind: "answer",
				person,
				answer: type === undefined ? reply.value : type.answerAt(reply.value, reply.version),
			});
		if (reply?.kind === "decline")
			responses.push({ kind: "decline", person, ...(reply.why === undefined ? {} : { why: reply.why }) });
	}
	return { addressees, responses, expired, ...(row.removed === undefined ? {} : { removed: row.removed }) };
}

function outcomeOf(
	request: RequestId,
	at: EpochMs,
	decision: RequestDecision,
	members: readonly Recipient[],
	tally: RequestTally,
	reads: ListReads,
): RequestOutcome {
	return decision.kind === "declined"
		? { request, at, ...decision, name: reads.c.persons.get({ person: decision.by })?.name ?? "Person" }
		: { request, at, ...decision, answers: settledAnswers(reads, members, tally) };
}

function settledAnswers(reads: ListReads, members: readonly Recipient[], tally: RequestTally): RequestAnswer[] {
	const times = new Map(members.map(({ person, respondedAt }) => [person, respondedAt]));
	return tally.responses.map((response) => {
		const at = times.get(response.person);
		return {
			person: response.person,
			name: reads.c.persons.get({ person: response.person })?.name ?? "Person",
			...(at === undefined ? {} : { at }),
			answer: response.kind === "answer" ? response.answer : null,
		};
	});
}

/** Projects individual answers through the current form, keeping the settled result and snapshot metadata. */
function withInterpretedAnswers(outcome: RequestOutcome, answers: readonly RequestAnswer[]): RequestOutcome {
	if (outcome.kind !== "resolved" && outcome.kind !== "expired") return outcome;
	const by = new Map(answers.map((answer) => [answer.person, answer]));
	return {
		...outcome,
		answers: outcome.answers.map((stored) => {
			const interpreted = by.get(stored.person);
			return interpreted === undefined ? stored : { ...stored, answer: interpreted.answer };
		}),
	};
}

function forgetResponses(outcome: RequestOutcome, removed: ReadonlySet<PersonId>): RequestOutcome | null {
	if (outcome.kind === "resolved" || outcome.kind === "expired") {
		const answers = outcome.answers.filter(({ person }) => !removed.has(person));
		return answers.length === outcome.answers.length ? null : { ...outcome, answers };
	}
	if (outcome.kind === "declined" && removed.has(outcome.by))
		return { kind: "declined", request: outcome.request, at: outcome.at, by: NO_PERSON };
	return null;
}

/** Use the frozen rule to settle. The declaration checks and invokes a custom resolver in the same call. */
function decideRequest(type: RequestType, row: RequestRow, input: RequestRow["input"], tally: RequestTally) {
	const rule = row.rule.kind === "custom" ? row.rule : type.ruleAt(input, row.rule, row.version);
	return type.decide(input, rule, tally);
}

/** Compatibility is checked without projecting names, outcomes or the asker's conversation. */
async function interpretRequest(
	row: RequestRow,
	type: RequestType | undefined,
	replies: () => AsyncIterable<Recipient> | readonly Recipient[],
): Promise<InterpretedRequest | undefined> {
	if (type === undefined) return undefined;
	let form: InterpretedRequest;
	try {
		const input = type.inputAt(row.input, row.version);
		// A historical custom outcome remains readable after the function that decided it goes away.
		const rule =
			row.outcome !== null && row.rule.kind === "custom" ? row.rule : type.ruleAt(input, row.rule, row.version);
		form = { input, rule, description: type.describeInput(input) };
	} catch {
		// An unreadable form leaves the stored values under their original visibility policy.
		return undefined;
	}
	if (row.version === type.version) return form;
	let answers: Map<PersonId, RequestAnswer["answer"]> | undefined;
	for await (const { person, reply } of replies()) {
		if (reply?.kind !== "answer" || reply.version === type.version) continue;
		try {
			const answer = type.answerAt(reply.value, reply.version);
			if (answer !== reply.value) {
				answers ??= new Map();
				answers.set(person, answer);
			}
		} catch {
			return undefined;
		}
	}
	return answers === undefined ? form : { ...form, answers };
}

function answersOf(
	reads: ListReads,
	members: readonly Recipient[],
	interpreted?: ReadonlyMap<PersonId, RequestAnswer["answer"]>,
): RequestAnswer[] {
	return members.flatMap(({ person, reply, respondedAt }) => {
		if (reply === null) return [];
		const answer = interpreted?.get(person);
		return [
			{
				person,
				name: reads.c.persons.get({ person })?.name ?? "Person",
				...(respondedAt === undefined ? {} : { at: respondedAt }),
				answer: reply.kind === "decline" ? null : answer === undefined ? reply.value : answer,
			},
		];
	});
}
