// A shared text per thing (target §4, "A text per thing"): text several people and agents edit at once, each seeing
// the others' text and cursors live. A kind spreads the members `<plugin>Plugin.text(short)` gives into its contract
// (`text`, `textOpen`, `textEdit`, `textSelect`, `textCursors` for `short` "text"); `<plugin>Plugin.textServer`
// declares the text's owner, one `local` per thing, served by `thingServer`'s `texts`; `ThingText.at` in the kind's
// factory gives the members' implementations and the server's own writers (agents' replacements, a whole new text).
//
// The owner keeps nothing of its own: each step (a client's open, a batch, a server edit) runs in its source's
// transaction on the state as committed (`text-source.ts`), so a row is published to every client and persisted in
// one commit, in the order the owner took them. Clients follow the source's log window and read a snapshot once
// (`textOpen`); their batches (`textEdit`) carry the lineage they were made on and their client's number, given to the
// caller at its open and checked at every edit and select. The mutations' rules: `text-mutations.ts`; the client's:
// `text-client.ts`.

import {
	arr,
	bool,
	type Ctx,
	callerKeyOf,
	type EventMember,
	event,
	type FacetHost,
	type Implementation,
	int,
	invalid,
	lit,
	method,
	nul,
	nullable,
	obj,
	opt,
	type P4Principal,
	type Self,
	type Static,
	str,
	ThingId,
	tuple,
	union,
	uuidv7,
	type Watchable,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import type { DocumentDefiner, Local } from "../api/v1/shared/plugin.ts";
import type { Caller } from "./contract.ts";
import type { IdOf, ThingKind } from "./kind.ts";
import type { Deleted } from "./lifecycle.ts";
import { messages } from "./messages.ts";
import { foldDue, foldStep, foldWatch } from "./text-fold.ts";
import {
	applyBatch,
	BatchSeq,
	ClientNumber,
	joined,
	type LogState,
	snapshotOf,
	TextLog,
	TextOpened,
} from "./text-log.ts";
import { applyMutation, type Mutation, Mutation as MutationSchema } from "./text-mutations.ts";
import {
	defineTextStore,
	documentSource,
	type SourceArgs,
	serveTextStore,
	type TextSource,
	type TextStep,
	type TextStoreOwner,
	textStoreHandle,
} from "./text-source.ts";

/** A selection as ids: its anchor's and its head's cursors (`text-client.ts`'s `CursorIds`), the bunch `null` at 0. */
export const TextSelection = tuple([nullable(str()), int({ min: 0 }), nullable(str()), int({ min: 0 })]);

/** A selection as ids (see `TextSelection`). */
export type TextSelection = Static<typeof TextSelection>;

/**
 * Someone's cursor on a text: their client's number, their name (a person's, or an agent's session's), their selection
 * (`null`: gone), the lineage its ids are of, and whether it is an agent's.
 */
export const TextCursor = obj({
	client: ClientNumber,
	name: str(),
	selection: nullable(TextSelection),
	/** The lineage its ids are of: ids name characters within one lineage only (`text-fold.ts`). */
	lineage: str(),
	/** An agent's: shown for a moment after its edit (`AGENT_CURSOR_MS`), then gone. */
	agent: bool(),
});

/** Someone's cursor (see `TextCursor`). */
export type TextCursor = Static<typeof TextCursor>;

/** `textOpen`'s arguments: a client reopening (behind the window) names its lineage and number, kept on that lineage. */
export const TextOpenArgs = obj({ lineage: opt(str()), client: opt(ClientNumber) });

/** `textEdit`'s arguments: a batch, made on `lineage` by client `client`, its `seq`th. */
export const TextEditArgs = obj({
	lineage: str(),
	client: ClientNumber,
	seq: BatchSeq,
	mutations: arr(MutationSchema, { min: 1 }),
});

/** `textEdit`'s arguments (see `TextEditArgs`). */
export type TextEditArgs = Static<typeof TextEditArgs>;

/**
 * What a batch came to: applied (the counter its row has, or the counter then when the owner dropped all of it), or a
 * resync to do first (the text has another lineage now, or the client's number isn't the caller's on it).
 */
export const TextEdited = union([
	obj({ kind: lit("applied"), counter: int({ min: 0 }) }),
	obj({ kind: lit("resync") }),
]);

/** What a batch came to (see `TextEdited`). */
export type TextEdited = Static<typeof TextEdited>;

/** `textSelect`'s arguments: client `client`'s selection on `lineage`, `null` once it leaves. */
export const TextSelectArgs = obj({ lineage: str(), client: ClientNumber, selection: nullable(TextSelection) });

/** An exact replacement in the text now: `old` occurs in it exactly once. */
export const TextReplacement = obj({ old: str({ min: 1 }), new: str() });

/** An exact replacement (see `TextReplacement`). */
export type TextReplacement = Static<typeof TextReplacement>;

/** The members a kind spreads into its contract for a text named `S` (see `textMembers`). */
export type TextMembers<S extends string> = {
	/** `<plugin>.<S>`: the owner's name, and its store's (`-store`, `-log`, `-snapshot`). */
	readonly name: string;
	readonly short: S;
	readonly state: { readonly [K in S]: typeof TextLog };
	readonly methods: {
		readonly [K in `${S}Open`]: ReturnType<typeof method<typeof TextOpenArgs, typeof TextOpened>>;
	} & {
		readonly [K in `${S}Edit`]: ReturnType<typeof method<typeof TextEditArgs, typeof TextEdited>>;
	} & { readonly [K in `${S}Select`]: ReturnType<typeof method<typeof TextSelectArgs, ReturnType<typeof nul>>> };
	readonly events: { readonly [K in `${S}Cursors`]: typeof TextCursor };
	/** What reading takes: the log, a snapshot, showing one's own cursor and seeing the others'. */
	readonly reads: readonly [S, `${S}Open`, `${S}Select`, `${S}Cursors`];
	/** What writing adds: edits. */
	readonly writes: readonly [`${S}Edit`];
};

/** The members of a text named `short`, its owner named `name` (`<plugin>Plugin.text`). */
export function textMembers<const S extends string>(name: string, short: S): TextMembers<S> {
	// Keys made of `short` are the mapped types' keys: TypeScript can't follow a computed key to them.
	return {
		name,
		short,
		state: { [short]: TextLog } as TextMembers<S>["state"],
		methods: {
			[`${short}Open`]: method(TextOpenArgs, TextOpened),
			[`${short}Edit`]: method(TextEditArgs, TextEdited),
			[`${short}Select`]: method(TextSelectArgs, nul()),
		} as TextMembers<S>["methods"],
		events: { [`${short}Cursors`]: TextCursor } as TextMembers<S>["events"],
		reads: [short, `${short}Open`, `${short}Select`, `${short}Cursors`],
		writes: [`${short}Edit`],
	};
}

/** What `<plugin>Plugin.textServer` takes, for `K`'s things. */
export type ThingTextOptions<K extends ThingKind = ThingKind> = {
	/** The stored log's and snapshot's version: a schema change is a higher one (data.md). */
	readonly version: number;
	/** The thing's source (`text-source.ts`); by default `documentSource(store)`, the text kept in the base's store. */
	readonly source?: (args: SourceArgs<IdOf<K>>) => TextSource;
	/** The longest text in UTF-16 code units: a batch that would leave it longer is refused (`tooLong`). */
	readonly maxLength?: number;
};

/** A text's members as one kind object implements them, for a caller (`ThingText.at`'s `members`). */
export type TextImplementation<S extends string> = { readonly [K in S]: () => Watchable<TextLog> } & {
	readonly [K in `${S}Cursors`]: () => EventMember<TextCursor>;
} & {
	readonly [K in `${S}Open`]: (args: Static<typeof TextOpenArgs>, ctx: Ctx<P4Principal>) => Promise<TextOpened>;
} & { readonly [K in `${S}Edit`]: (args: TextEditArgs, ctx: Ctx<P4Principal>) => Promise<TextEdited> } & {
	readonly [K in `${S}Select`]: (args: Static<typeof TextSelectArgs>, ctx: Ctx<P4Principal>) => Promise<null>;
};

/** A thing's text as one kind object holds it (`ThingText.at`). */
export type ThingTextAt<S extends string> = {
	/** The kind's text members for the caller: spread them into `implement`'s answer. */
	readonly members: TextImplementation<S>;
	/** The text now, read on the owner's line. */
	read(ctx: Ctx<P4Principal>): Promise<string>;
	/**
	 * Applies `edits` in order to the text now, each `old` occurring exactly once in the text it applies to, as the
	 * server's own mutations (they merge with whoever types); answers the row's counter. Refused, nothing written, when
	 * one doesn't apply (`textNotFound`, `textNotUnique`).
	 */
	replace(edits: readonly TextReplacement[], ctx: Ctx<P4Principal>): Promise<number>;
	/** Makes the text `text`: the difference to the text now, as the server's own mutations. Answers the counter. */
	setText(text: string, ctx: Ctx<P4Principal>): Promise<number>;
};

/** A shared text per thing of kind `K` (see the file's head). */
export type ThingText<K extends ThingKind, S extends string> = {
	readonly name: string;
	/** In a factory only: thing `thing`'s text for `caller`, its owner held while the object lives. */
	at(self: Self<P4Principal>, thing: IdOf<K>, caller: Caller): ThingTextAt<S>;
	/** Its owner and store, for `thingServer` (`serveThingText`). */
	readonly "~owner": ThingTextOwner;
};

/** What `serveThingText` serves: the owner's contract, its store, its source, and its kind's name. */
export type ThingTextOwner = {
	readonly name: string;
	readonly kind: string;
	readonly Owner: TextOwnerContract;
	readonly store: TextStoreOwner;
	readonly source: (args: SourceArgs) => TextSource;
	readonly maxLength: number | undefined;
};

/** A text of kind `K`'s things, of any name, as `thingServer`'s `texts` takes it. */
export type TextOf<K extends { readonly contract: unknown }> = {
	readonly "~owner": ThingTextOwner;
	at(self: Self<P4Principal>, thing: never, caller: Caller): unknown;
} & { readonly "~kind"?: K };

/** The owner's contract: one per thing. */
export type TextOwnerContract = ReturnType<typeof makeOwner>;

/** Chord's definers `defineThingText` makes the owner and store with (`/v1` exports neither). */
type ThingTextDefiners = { readonly local: Local; readonly document: DocumentDefiner };

/** Declares the owner and store of text `members` of `Kind`'s things. */
export function defineThingText<K extends ThingKind, S extends string>(
	Kind: K,
	members: TextMembers<S>,
	{ version, source = ({ store }) => documentSource(store), maxLength }: ThingTextOptions<K>,
	definers: ThingTextDefiners,
): ThingText<K, S> {
	const Owner = makeOwner(members.name, definers.local);
	const store = defineTextStore(members.name, version, definers);
	const { short } = members;
	return {
		name: members.name,
		// The owner is served for this kind's things only (`thingServer` refuses another kind's), so its thing is `K`'s.
		"~owner": {
			name: members.name,
			kind: Kind.name,
			Owner,
			store,
			source: source as ThingTextOwner["source"],
			maxLength,
		},
		at: (self, thing, caller) => {
			const owner = self.get(Owner, { thing });
			const who = callerKeyOf(caller);
			// Keys made of `short` are the mapped type's: TypeScript can't follow a computed key to them.
			const implementation = {
				[short]: () => owner.log,
				[`${short}Cursors`]: () => owner.cursors,
				[`${short}Open`]: (args: Static<typeof TextOpenArgs>, ctx: Ctx<P4Principal>) =>
					owner.open({ ...args, who }, ctx),
				[`${short}Edit`]: (args: TextEditArgs, ctx: Ctx<P4Principal>) => owner.edit({ ...args, who }, ctx),
				[`${short}Select`]: (args: Static<typeof TextSelectArgs>, ctx: Ctx<P4Principal>) =>
					owner.select({ ...args, who, name: nameOf(ctx.principal) }, ctx),
			} as unknown as TextImplementation<S>;
			return {
				members: implementation,
				read: async (ctx) => (await owner.read(ctx)).text,
				replace: async (edits, ctx) =>
					owner.replace({ edits: [...edits], who, name: await shownName(caller, ctx) }, ctx),
				setText: async (text, ctx) => owner.setText({ text, who, name: await shownName(caller, ctx) }, ctx),
			};
		},
	};
}

/** The name a cursor shows: a person's; an agent's or the server's is empty (the page names it). */
function nameOf(principal: P4Principal | undefined): string {
	return principal?.kind === "person" ? principal.name : "";
}

/**
 * The name a server edit's cursor shows for `caller`: a session's agents by their session's name (as the transcript
 * names another session's agent), read as they see it; a person's own; empty for the server (the page names it).
 */
async function shownName(caller: Caller, ctx: Ctx<P4Principal>): Promise<string> {
	if (caller.kind === "person") return nameOf(ctx.principal);
	if (caller.kind === "server") return "";
	const session = await ctx.get(Workspace, { workspace: caller.session as string as WorkspaceId });
	try {
		const info = session.info?.value;
		return info?.present === true ? info.name : "";
	} finally {
		session.release();
	}
}

function makeOwner(name: string, local: Local) {
	const Who = str({ min: 1 });
	return local(name, {
		version: 1,
		params: { thing: ThingId },
		members: {
			/** The log window clients follow. */
			log: TextLog,
			/** The cursors clients show, each as its client last selected. */
			cursors: event(TextCursor),
			/** A snapshot of the text now, and the caller's client number on it. */
			open: method(obj({ who: Who, lineage: opt(str()), client: opt(ClientNumber) }), TextOpened),
			/** Applies a batch of the caller's client. */
			edit: method(
				obj({ who: Who, lineage: str(), client: ClientNumber, seq: BatchSeq, mutations: arr(MutationSchema) }),
				TextEdited,
			),
			/** Shows the caller's client's selection to the others. */
			select: method(
				obj({
					who: Who,
					name: str(),
					lineage: str(),
					client: ClientNumber,
					selection: nullable(TextSelection),
				}),
				nul(),
			),
			/** The text now and its counter. */
			read: method(undefined, obj({ text: str(), counter: int({ min: 0 }) })),
			/** The server's exact replacements in the text now; answers the counter. */
			replace: method(obj({ edits: arr(TextReplacement), who: Who, name: str() }), int({ min: 0 })),
			/** The server's whole new text, as its difference to the text now; answers the counter. */
			setText: method(obj({ text: str(), who: Who, name: str() }), int({ min: 0 })),
		},
	});
}

/** Serves text `owner`'s store and its owner (one per thing) on `host`. */
export function serveThingText(host: FacetHost<P4Principal>, owner: ThingTextOwner): void {
	serveTextStore(host, owner.store);
	host.serve(owner.Owner, ({ thing }, self) => serveOwner(owner, thing as ThingId, self));
}

/** The owner's members for thing `thing` (see the file's head). */
function serveOwner(
	{ name, store, source: sourceOf, maxLength }: ThingTextOwner,
	thing: ThingId,
	self: Self<P4Principal>,
): Implementation<TextOwnerContract, Ctx<P4Principal>> {
	const source = sourceOf({ thing, store: textStoreHandle(self, store, thing) });
	const cursors = self.events<TextCursor>();
	// When the ids are due a fold (`text-fold.ts`): checked after each batch, measured every so many mutations.
	const watch = foldWatch();
	/**
	 * Folds the ids of lineage `lineage` into a new one: a commit of its own, its row telling every client. Two steps
	 * finding a fold due at once fold once: the second finds the lineage left.
	 */
	const fold = (lineage: string, ctx: Ctx<P4Principal>) =>
		source.commit(
			(current) =>
				current.lineage === lineage
					? { ...foldStep(current, uuidv7()), result: null }
					: { state: current, row: undefined, result: null },
			ctx,
		);
	// Each client's caller, by number, as given or confirmed at an open on this owner: an edit or a select by another
	// caller is refused. Lives with the owner; a reopen after the owner's restart confirms it again.
	const callers = new Map<number, string>();
	// The server's own clients, one per caller (each agent its own: its own colour and caret), each its number, next
	// bunch and batch, joined at the caller's first edit (an agent's replacement, an outside change) on this owner.
	const own = new Map<string, Promise<{ readonly client: number; bunches: number; seq: number }>>();
	/** Caller `who`'s server client, joined at its first edit. */
	const ownClient = (who: string, ctx: Ctx<P4Principal>) => {
		let joining = own.get(who);
		if (joining === undefined) {
			joining = source
				.commit((current) => {
					const join = joined(current);
					return { ...join, result: { client: join.client, bunches: 0, seq: 1 } };
				}, ctx)
				.catch((error: unknown) => {
					// A join that failed is tried again by the next edit.
					own.delete(who);
					throw error;
				});
			own.set(who, joining);
		}
		return joining;
	};
	/**
	 * Applies caller `who`'s server edit (`made` on the state now, in bunches it gets from `bunch`), and shows where it
	 * wrote as a cursor named `shown` (`agent`, it fades: `AGENT_CURSOR_MS`); answers the counter.
	 */
	const serverEdit = async (
		who: string,
		shown: string,
		made: (current: LogState, bunch: () => string) => Mutation[],
		ctx: Ctx<P4Principal>,
	): Promise<number> => {
		const me = await ownClient(who, ctx);
		const { counter, due, lineage, selection } = await source.commit((current) => {
			const bunch = () => `${me.client.toString(36)}.${(me.bunches++).toString(36)}`;
			const mutations = made(current, bunch);
			const { state, row } = applyBatch(current, me.client, me.seq++, mutations);
			checkLength(state, current, maxLength, name);
			const result = {
				counter: state.counter,
				due: foldDue(state, mutations.length, watch),
				lineage: state.lineage,
				selection: lastWritten(mutations),
			};
			return { state, row, result };
		}, ctx);
		if (selection !== undefined) cursors.emit({ client: me.client, name: shown, selection, lineage, agent: true });
		if (due) await fold(lineage, ctx);
		return counter;
	};
	const setText = (who: string, shown: string, text: string, ctx: Ctx<P4Principal>) =>
		serverEdit(who, shown, (current, bunch) => differenceAsMutations(current, text, bunch()), ctx);
	const follow = source.follow;
	if (follow !== undefined)
		self.open(
			// Outside changes are the server's own, shown under no name (the page names them).
			async () => follow({ setText: async (text, ctx) => void (await setText("server", "", text, ctx)) }),
			(stop) => stop(),
		);
	return {
		log: source.log,
		cursors,
		open: async ({ who, lineage, client }, ctx) => {
			const opened = await source.commit((current) => {
				// A client behind the window on the same lineage keeps its number (no join row: nobody else falls behind).
				if (client !== undefined && lineage === current.lineage && (callers.get(client) ?? who) === who)
					return { state: current, row: undefined, result: { state: current, client } };
				const join = joined(current);
				return { state: join.state, row: join.row, result: { state: join.state, client: join.client } };
			}, ctx);
			callers.set(opened.client, who);
			// Made whole outside the line: O(n), and nothing else waits for it.
			return { snapshot: snapshotOf(opened.state), client: opened.client };
		},
		edit: async ({ who, lineage, client, seq, mutations }, ctx) => {
			if (callers.get(client) !== who) return RESYNC;
			// Wire input: a client makes ids only in its own bunches.
			const prefix = `${client.toString(36)}.`;
			if (!mutations.every((mutation) => ownsIds(mutation, prefix)))
				throw invalid("args", `${name}: a mutation makes ids outside client ${client}'s bunches`);
			const { edited, due } = await source.commit((current): TextStep<{ edited: TextEdited; due: boolean }> => {
				if (lineage !== current.lineage)
					return { state: current, row: undefined, result: { edited: RESYNC, due: false } };
				const { state, row } = applyBatch(current, client, seq, mutations);
				checkLength(state, current, maxLength, name);
				return {
					state,
					row,
					result: {
						edited: { kind: "applied", counter: state.counter },
						due: foldDue(state, mutations.length, watch),
					},
				};
			}, ctx);
			// The fold after the batch's own commit: its answer names the batch's counter, which the fold's row follows.
			if (due) await fold(lineage, ctx);
			return edited;
		},
		select: async ({ who, name: shown, client, selection, lineage }) => {
			// A select from a caller that isn't the client's, or on a lineage the text has left, changes nothing.
			if (callers.get(client) === who && lineage === source.log.value.lineage)
				cursors.emit({ client, name: shown, selection, lineage, agent: false });
			return null;
		},
		read: (ctx) =>
			source.commit(
				(current) => ({
					state: current,
					row: undefined,
					result: { text: current.text.text.toString(), counter: current.counter },
				}),
				ctx,
			),
		replace: ({ edits, who, name: shown }, ctx) =>
			serverEdit(who, shown, (current, bunch) => replacementsAsMutations(current, edits, bunch), ctx),
		setText: ({ text, who, name: shown }, ctx) => setText(who, shown, text, ctx),
	};
}

const RESYNC: TextEdited = { kind: "resync" };

/**
 * Where `mutations` wrote last, as a selection of ids: the last insert's characters selected, or a caret where the
 * last delete took its stretch; `undefined` when they wrote nothing.
 */
function lastWritten(mutations: readonly Mutation[]): TextSelection | undefined {
	const last = mutations.at(-1);
	if (last === undefined) return undefined;
	switch (last[0]) {
		case 0:
		case 1:
			return [last[1], last[2], last[1], last[2] + last[3].length];
		case 2:
		case 3:
			return [last[1], last[2], last[3], last[4] + last[5].length - 1];
		case 4:
			// The start's id is deleted: a cursor at it stands where its stretch was.
			return [last[1], last[2], last[1], last[2]];
	}
}

/** Kind hook `deleted` (if any), then the retirement of the thing's text of each of `owners`: safe to repeat. */
export function deletedWithTexts(deleted: Deleted | undefined, owners: readonly ThingTextOwner[]): Deleted | undefined {
	if (owners.length === 0) return deleted;
	return async (thing, ctx) => {
		await deleted?.(thing, ctx);
		for (const { store } of owners) await (await ctx.get(store.Store, {})).retire({ thing }, ctx);
	};
}

/** Whether `mutation` makes ids only in bunches starting with `prefix` (a delete makes none). */
function ownsIds(mutation: Mutation, prefix: string): boolean {
	switch (mutation[0]) {
		case 0:
		case 1:
			return mutation[1].startsWith(prefix);
		case 2:
		case 3:
			return mutation[3].startsWith(prefix);
		case 4:
			return true;
	}
}

/** Refuses a step that leaves the text longer than `maxLength` and longer than it was. */
function checkLength(state: LogState, before: LogState, maxLength: number | undefined, name: string): void {
	const length = state.text.text.length;
	if (maxLength === undefined || length <= maxLength || length <= before.text.text.length) return;
	throw invalid("args", `${name}: the text would be ${length} code units long; at most ${maxLength}`, {
		message: messages.message("textTooLong"),
	});
}

/**
 * `edits` as the server's mutations on `current`, each `old` exactly once in the text as the edits before left it:
 * a delete of its stretch and an insert after the character before it, in a bunch of its own.
 */
function replacementsAsMutations(
	current: LogState,
	edits: readonly TextReplacement[],
	bunch: () => string,
): Mutation[] {
	const made: Mutation[] = [];
	let state = current.text;
	for (const edit of edits) {
		const text = state.text.toString();
		const at = text.indexOf(edit.old);
		if (at < 0)
			throw textRefused(`a replacement's old text is not in the text: ${preview(edit.old)}`, "textNotFound");
		if (text.indexOf(edit.old, at + 1) >= 0)
			throw textRefused(
				`a replacement's old text is in the text more than once (give more of it): ${preview(edit.old)}`,
				"textNotUnique",
			);
		for (const mutation of stretchAsMutations(state, at, at + edit.old.length, edit.new, bunch)) {
			const applied = applyMutation(state, mutation);
			// Made on this state by its own rules: it applies.
			if (applied.kind === "applied") state = applied.state;
			made.push(mutation);
		}
	}
	return made;
}

/** The text `next` as the server's mutations on `current`: the one stretch between their common start and end. */
function differenceAsMutations(current: LogState, next: string, bunch: string): Mutation[] {
	const text = current.text.text.toString();
	let head = 0;
	const shorter = Math.min(text.length, next.length);
	while (head < shorter && text.charCodeAt(head) === next.charCodeAt(head)) head++;
	let tail = 0;
	while (tail < shorter - head && text.charCodeAt(text.length - 1 - tail) === next.charCodeAt(next.length - 1 - tail))
		tail++;
	// Never between the halves of a surrogate pair.
	if (head > 0 && isHigh(text.charCodeAt(head - 1))) head--;
	if (tail > 0 && isLow(text.charCodeAt(text.length - tail))) tail--;
	return stretchAsMutations(current.text, head, text.length - tail, next.slice(head, next.length - tail), () => bunch);
}

/** Replacing `from` to `to` of `state` with `insert`: a delete and an insert after the character before `from`. */
function stretchAsMutations(
	state: LogState["text"],
	from: number,
	to: number,
	insert: string,
	bunch: () => string,
): Mutation[] {
	const made: Mutation[] = [];
	if (to > from) {
		const start = state.ids.at(from);
		const end = state.ids.at(to - 1);
		made.push([4, start.bunchId, start.counter, end.bunchId, end.counter, to - from]);
	}
	if (insert !== "") {
		const after = from === 0 ? null : state.ids.at(from - 1);
		made.push([2, after?.bunchId ?? null, after?.counter ?? 0, bunch(), 0, insert]);
	}
	return made;
}

/** The start of `text` for a refusal: enough to find it. */
function preview(text: string): string {
	return JSON.stringify(text.length > 80 ? `${text.slice(0, 80)}…` : text);
}

/** A replacement that doesn't apply (`detail` for agents and logs, `key` the message people read). */
function textRefused(detail: string, key: "textNotFound" | "textNotUnique") {
	return invalid("args", `text: ${detail}`, { message: messages.message(key) });
}

function isHigh(code: number): boolean {
	return code >= 0xd800 && code <= 0xdbff;
}

function isLow(code: number): boolean {
	return code >= 0xdc00 && code <= 0xdfff;
}
