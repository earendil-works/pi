// Reads of a person's Inbox on the Things store's transaction line.

import {
	and,
	type ColumnsOf,
	epochNow,
	eq,
	lt,
	NO_TIME,
	obj,
	type P4Principal,
	type PersonId,
	query,
	type RowOf,
	type Static,
	type StoreSelf,
	type Table,
	type TableItem,
	type Tx,
} from "@earendil-works/p4/v1";
import type { ListReads } from "./list-rows.ts";
import {
	publicRequestOutcome,
	type RequestAnswer,
	RequestInboxFields,
	type StoredRequestPage,
	type StoredRequestView,
} from "./request-contract.ts";
import { RequestAddressees, type RequestForms, Requests } from "./request-tables.ts";
import type { RequestType } from "./request-type.ts";
import { reaches } from "./rungs.ts";

type RequestRow = RowOf<ColumnsOf<typeof Requests>>;
type Recipient = RowOf<ColumnsOf<typeof RequestAddressees>>;
const InboxArgs = obj(RequestInboxFields);
type InboxArgs = Static<typeof InboxArgs>;

/** Indexed reads and recipient policy for the Inbox. */
export class RequestReads {
	readonly #rows;
	readonly #addressees;
	readonly #forms;
	readonly #reads;
	readonly #types;

	constructor(
		self: StoreSelf<P4Principal>,
		forms: Table<ColumnsOf<typeof RequestForms>, readonly ["type"]>,
		reads: () => ListReads,
		types: () => ReadonlyMap<string, TableItem<RequestType>>,
	) {
		this.#rows = self.table(Requests);
		this.#addressees = self.table(RequestAddressees);
		this.#forms = forms;
		this.#reads = reads;
		this.#types = types;
	}

	/** The newest change to a person's request rows. */
	changes(self: StoreSelf<P4Principal>) {
		return self.queries(
			this.#addressees,
			{ map: ({ revision }) => revision, reads: ["revision"] },
			{
				latest: ({ person }: { person: PersonId }) =>
					query(RequestAddressees)
						.where((r) => eq(r.person, person))
						.orderBy((r) => r.revision, "desc"),
			},
		);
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
		for await (const member of tx.rows(this.#addressees, recipients)) {
			if (!member.eligible || member.reply !== null) continue;
			const row = await tx.get(this.#rows, { request: member.request });
			if (
				row !== undefined &&
				row.outcome === null &&
				row.expiresAt > now &&
				mayAnswer(this.#reads(), row, person)
			) {
				const type = await this.#type(tx, row.type);
				if (type === undefined) continue;
				try {
					type.ruleAt(type.inputAt(row.input, row.version), row.rule, row.version);
					count++;
				} catch {
					// An unreadable input or rule is not actionable.
				}
			}
		}
		return count;
	}

	async #type(tx: Tx, name: string): Promise<RequestType | undefined> {
		const type = this.#types().get(name)?.value;
		if (type === undefined) return undefined;
		return requestFormAllows(type, await tx.get(this.#forms, { type: name })) ? type : undefined;
	}

	async #view(tx: Tx, row: RequestRow, member: Recipient): Promise<StoredRequestView | undefined> {
		const { person } = member;
		const reads = this.#reads();
		const who = reads.rules.who({ kind: "person", person });
		const requester = row.by.kind === "person" && row.by.person === person;
		const seesPlace = reads.rules.presentAt(row.workspace, who);
		if (!member.eligible && !requester && !seesPlace && row.outcome?.kind !== "closed") return undefined;

		const type = await this.#type(tx, row.type);
		const members: Recipient[] = [];
		for await (const addressee of tx.rows(
			this.#addressees,
			query(RequestAddressees).where((r) => eq(r.request, row.request)),
		))
			if (addressee.eligible) members.push(addressee);
		let input = row.input;
		let rule = row.rule;
		let description = row.type;
		let available = false;
		let answers: RequestAnswer[] | undefined;
		if (type !== undefined) {
			try {
				const current = type.inputAt(row.input, row.version);
				const currentRule = type.ruleAt(current, row.rule, row.version);
				const described = type.describeInput(current);
				answers = answersOf(reads, members, type);
				input = current;
				rule = currentRule;
				description = described;
				available = true;
			} catch {
				// A failed migration leaves the stored values readable under their original visibility policy.
			}
		}
		answers ??= answersOf(reads, members);
		const youAnswered = member.reply !== null;
		const publicTally =
			requester ||
			(member.eligible &&
				(row.closedAt !== NO_TIME || row.tally === "always" || (row.tally === "after-answer" && youAnswered)));
		const open = row.outcome === null && row.expiresAt > epochNow();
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
			input,
			description,
			...(type?.title === undefined ? {} : { title: type.title }),
			...(type?.waiting === undefined ? {} : { waiting: type.waiting }),
			rule,
			atLeast: row.atLeast,
			raisedAt: row.raisedAt,
			expiresAt: row.expiresAt,
			eligible: members.length + (row.removed ?? 0),
			answered: members.filter(({ reply }) => reply?.kind === "answer").length,
			declined: members.filter(({ reply }) => reply?.kind === "decline").length,
			canAnswer: member.eligible && available && open && mayAnswer(reads, row, person),
			canWithdraw: requester && open,
			outcome: row.outcome === null || publicTally ? row.outcome : publicRequestOutcome(row.outcome),
			...(row.delivery === undefined ? {} : { delivery: row.delivery }),
			available,
			youAnswered,
			youDeclined: member.reply?.kind === "decline",
			...(own === undefined || member.reply?.kind !== "answer" ? {} : { yourAnswer: own.answer }),
			...(publicTally ? { answers } : {}),
			...(session === undefined || sessionLine === undefined ? {} : { askingSession: session }),
			...(session === undefined || sessionLine === undefined || row.origin === undefined
				? {}
				: {
						conversation: {
							session,
							key: row.origin.conversation,
							...(row.origin.toolCall === undefined ? {} : { toolCall: row.origin.toolCall }),
							...(row.entry === undefined ? {} : { entry: row.entry }),
							...(row.ancestors === undefined ? {} : { ancestors: row.ancestors }),
						},
					}),
		};
	}
}

/** The type can follow the last accepted form without a downgrade or an unversioned schema change. */
export function requestFormAllows(type: RequestType, recorded?: RowOf<ColumnsOf<typeof RequestForms>>): boolean {
	if (recorded === undefined || type.version > recorded.version) return true;
	return type.version === recorded.version && type.fingerprint === recorded.fingerprint;
}

function mayAnswer(reads: ListReads, row: RequestRow, person: PersonId): boolean {
	const role = reads.rules.roleAt(reads.rules.who({ kind: "person", person }), row.workspace).role;
	return role !== "none" && reaches(role, row.atLeast);
}

function answersOf(reads: ListReads, members: readonly Recipient[], type?: RequestType): RequestAnswer[] {
	return members.flatMap(({ person, reply, respondedAt }) =>
		reply === null
			? []
			: [
					{
						person,
						name: reads.c.persons.get({ person })?.name ?? "Person",
						...(respondedAt === undefined ? {} : { at: respondedAt }),
						answer:
							reply.kind === "decline"
								? null
								: type === undefined
									? reply.value
									: type.answerAt(reply.value, reply.version),
					},
				],
	);
}
