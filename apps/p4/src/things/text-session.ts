// A shared text as one editor drives it (target §4, "A text per thing"; its page part for `useCollabText`): opens a
// snapshot, follows the owner's log, sends the editor's edits a batch at a time, resyncs when it fell behind or its
// batch came back `resync`, and shows and sees cursors. The rules of what is sent and shown are `text-client.ts`'s;
// this module only moves things between the editor, the client and the owner, and decides when.
//
// When: the editor's edits are taken at once (they show at once) and sent once per `schedule` tick (an animation frame
// on the page: typing within a frame is one batch), at most one batch out; the next goes when the answer comes. A
// batch whose call failed (the link went, the owner restarted) goes again when the next log value arrives, which is
// when the link is back: no timers. Cursors: the own one is sent at most once per tick, when it moved, and at once
// after a fold (its ids made anew); a cursor not heard from for `CURSOR_GONE_MS` is dropped (an agent's after
// `AGENT_CURSOR_MS`: it shows where an edit just wrote), and each client sends its cursor again every
// `CURSOR_AGAIN_MS` while it is open, so a page closed without a word (a crash, a lost link) leaves no cursor behind
// for long.

import type { ChangeSet } from "@codemirror/state";
import {
	type Context,
	type EventMember,
	isChordError,
	type NativeWatchable,
	type RefState,
	type Watchable,
} from "@earendil-works/p4/v1";
import { type CursorIds, TextClient } from "./text-client.ts";
import type { TextLog, TextOpened } from "./text-log.ts";
import type { TextCursor, TextEditArgs, TextEdited, TextSelection } from "./thing-text.ts";

/** What a session reaches of a text's members, as a holder of the kind's object has them. */
export type TextPort = {
	readonly log: Watchable<TextLog>;
	/** The held reference's state: once live again after a drop, a batch whose call failed goes again. */
	readonly state: NativeWatchable<RefState>;
	readonly cursors: EventMember<TextCursor>;
	open(args: { readonly lineage?: string; readonly client?: number }, ctx: Context): Promise<TextOpened>;
	select(
		args: { readonly lineage: string; readonly client: number; readonly selection: TextSelection | null },
		ctx: Context,
	): Promise<null>;
	/** Absent for a reader: their edits are not taken. */
	readonly edit?: (args: TextEditArgs, ctx: Context) => Promise<TextEdited>;
};

/** Someone else's cursor as an editor draws it: their name, their selection's positions in the text shown, an agent's? */
export type ShownCursor = {
	readonly client: number;
	readonly name: string;
	readonly anchor: number;
	readonly head: number;
	readonly agent: boolean;
};

/** The own selection's positions in the text shown. */
type SelectionAt = { readonly anchor: number; readonly head: number };

/** Someone else's cursor as heard: their name, selection, its lineage, whether an agent's, and when it was heard. */
type Other = {
	readonly name: string;
	readonly selection: TextSelection;
	readonly lineage: string;
	readonly agent: boolean;
	readonly heard: number;
};

/** What a session tells its editor. */
export type SessionListener = {
	/** The text shown changed (others' edits, a correction): apply `changes` to the editor's document. */
	changes(changes: ChangeSet): void;
	/** Others' cursors moved, came or went (positions in the text shown now). */
	cursors(): void;
	/** An edit was refused for good (`error`, its words in the caller's language through the page). */
	refused(error: unknown): void;
};

/** Calls `fn` once on the next tick (an animation frame on the page); answers its cancel. */
export type Schedule = (fn: () => void) => () => void;

/**
 * How long an agent's cursor shows after its edit: an agent's edit is a moment, not a presence, so its caret marks where
 * it just wrote and goes, and a finished agent leaves none behind. Long enough to see a run of edits as one presence.
 */
export const AGENT_CURSOR_MS = 4_000;

/** A cursor not heard from this long is dropped: three times `CURSOR_AGAIN_MS`, so one lost refresh drops nothing. */
export const CURSOR_GONE_MS = 60_000;

/** How often an open session sends its cursor again, so others can tell it is still there. */
export const CURSOR_AGAIN_MS = 20_000;

/** A shared text as one editor drives it (see the file's head). */
export class TextSession {
	readonly #port: TextPort;
	readonly #client: TextClient;
	#listener: SessionListener | undefined;
	readonly #schedule: Schedule;
	readonly #context: Context;
	#watch: Awaited<ReturnType<Watchable<TextLog>["watch"]>> | undefined;
	#stopCursors: (() => void) | undefined;
	#stopState: (() => void) | undefined;
	/** Whether a send waits for the next tick. */
	#sendQueued = false;
	#cancelSelect: (() => void) | undefined;
	#again: ReturnType<typeof setInterval> | undefined;
	#resync = false;
	#closed = false;
	#selection: TextSelection | null = null;
	#sentSelection: TextSelection | null | undefined;
	readonly #others = new Map<number, Other>();
	/** The timer that drops the agents' cursors once they fade, while one is shown. */
	#fade: ReturnType<typeof setTimeout> | undefined;

	private constructor(
		port: TextPort,
		opened: TextOpened,
		listener: SessionListener | undefined,
		schedule: Schedule,
		context: Context,
	) {
		this.#port = port;
		this.#client = new TextClient(opened);
		this.#listener = listener;
		this.#schedule = schedule;
		this.#context = context;
	}

	/** Opens a session on `port`: its snapshot read, its log and cursors followed until `close` or `context` ends. */
	static async open(
		port: TextPort,
		listener: SessionListener | undefined,
		schedule: Schedule,
		context: Context,
	): Promise<TextSession> {
		const session = new TextSession(port, await port.open({}, context), listener, schedule, context);
		await session.#start();
		return session;
	}

	/** Tells `listener` from now on (`undefined`: nobody; the editor reads `text` when it comes back). */
	listen(listener: SessionListener | undefined): void {
		this.#listener = listener;
	}

	/** The text shown. */
	get text(): TextClient["text"] {
		return this.#client.text;
	}

	/** Whether edits wait to be sent or answered. */
	get pending(): boolean {
		return this.#client.pending;
	}

	/** Others' cursors, where they are in the text shown (those whose ids aren't here yet left out). */
	cursors(): ShownCursor[] {
		const now = Date.now();
		const shown: ShownCursor[] = [];
		for (const [client, other] of this.#others) {
			if (now - other.heard > (other.agent ? AGENT_CURSOR_MS : CURSOR_GONE_MS)) {
				this.#others.delete(client);
				continue;
			}
			// Ids name characters within one lineage: one of another (before or after a fold) waits for its next word.
			if (other.lineage !== this.#client.lineage) continue;
			const anchor = this.#client.positionOf([other.selection[0], other.selection[1]]);
			const head = this.#client.positionOf([other.selection[2], other.selection[3]]);
			if (anchor !== undefined && head !== undefined)
				shown.push({ client, name: other.name, anchor, head, agent: other.agent });
		}
		return shown;
	}

	/**
	 * Takes the editor's `changes` on the text shown (they show at once) and sends them on the next tick. Answers a
	 * correction for the editor when one couldn't be taken as it was.
	 */
	edit(changes: ChangeSet): ChangeSet | undefined {
		const correction = this.#client.edit(changes);
		this.#sendSoon();
		return correction;
	}

	/** The editor's selection moved: shown to the others on the next tick. */
	select(anchor: number, head: number): void {
		const a = this.#client.cursorAt(anchor);
		const h = this.#client.cursorAt(head);
		this.#selection = [a[0], a[1], h[0], h[1]];
		this.#cancelSelect ??= this.#schedule(() => {
			this.#cancelSelect = undefined;
			void this.#sendSelection();
		});
	}

	/** Ends the session: its follows stop, its cursor goes from the others' editors. Pending edits still go out. */
	async close(): Promise<void> {
		if (this.#closed) return;
		this.#closed = true;
		this.#cancelSelect?.();
		clearInterval(this.#again);
		clearTimeout(this.#fade);
		this.#stopCursors?.();
		this.#stopState?.();
		await this.#watch?.stop();
		await this.#port
			.select({ lineage: this.#client.lineage, client: this.#client.client, selection: null }, this.#context)
			.catch(() => null);
	}

	async #start(): Promise<void> {
		const watch = await this.#port.log.watch(this.#context);
		this.#watch = watch;
		this.#receive(watch.value);
		watch.start(async (call) => {
			if (call.kind === "value") this.#receive(call.value);
		});
		const state = await this.#port.state.watch(this.#context);
		this.#stopState = () => void state.stop();
		state.start(async (call) => {
			if (call.kind !== "value" || call.value.kind !== "live") return;
			// Back after a drop: what failed meanwhile goes again.
			if (this.#resync) await this.#resyncNow();
			else this.#sendSoon();
		});
		const subscription = await this.#port.cursors.on(({ value }) => this.#heard(value), this.#context);
		this.#stopCursors = () => subscription.stop();
		this.#again = setInterval(() => {
			this.#sentSelection = undefined;
			void this.#sendSelection();
		}, CURSOR_AGAIN_MS);
	}

	#receive(log: TextLog): void {
		if (this.#closed) return;
		const lineage = this.#client.lineage;
		// A fold among the rows: the own selection's ids are the old lineage's, so it is taken by position first.
		const at = log.lineage === lineage ? undefined : this.#selectionAt();
		const received = this.#client.receive(log);
		if (received.kind === "resync") {
			this.#resync = true;
			void this.#resyncNow();
			return;
		}
		if (received.changes !== undefined) this.#listener?.changes(received.changes);
		if (at !== undefined && this.#client.lineage !== lineage) this.#reselect(at, received.changes);
		// The link is back, or the owner moved on: a batch whose call failed goes again.
		this.#sendSoon();
	}

	/** Where the own selection is in the text shown, unless there is none. */
	#selectionAt(): SelectionAt | undefined {
		const selection = this.#selection;
		if (selection === null) return undefined;
		const anchor = this.#client.positionOf([selection[0], selection[1]]);
		const head = this.#client.positionOf([selection[2], selection[3]]);
		// Unknown only when the batch that made its ids was refused.
		return anchor === undefined || head === undefined ? undefined : { anchor, head };
	}

	/**
	 * The ids were made anew (a fold): the own selection, at `at` before `changes` (the editor's, from the text shown
	 * then), taken as the new lineage's ids and shown to the others again at once, so it stays where it was on every page.
	 */
	#reselect(at: SelectionAt, changes: ChangeSet | undefined): void {
		this.select(changes?.mapPos(at.anchor) ?? at.anchor, changes?.mapPos(at.head) ?? at.head);
	}

	#heard(cursor: TextCursor): void {
		if (cursor.client === this.#client.client) return;
		const { client, name, selection, lineage, agent } = cursor;
		if (selection === null) this.#others.delete(client);
		else this.#others.set(client, { name, selection, lineage, agent, heard: Date.now() });
		this.#listener?.cursors();
		if (agent && selection !== null) this.#fadeNext();
	}

	/**
	 * Tells the editor again when the next agent's cursor fades (the oldest heard), and so on until none is left: one
	 * timer, however many agents. Cost: one walk of the others' cursors per agent's edit heard.
	 */
	#fadeNext(): void {
		clearTimeout(this.#fade);
		this.#fade = undefined;
		let oldest: number | undefined;
		for (const other of this.#others.values())
			if (other.agent && (oldest === undefined || other.heard < oldest)) oldest = other.heard;
		if (oldest === undefined) return;
		this.#fade = setTimeout(
			() => {
				const now = Date.now();
				for (const [client, other] of this.#others)
					if (other.agent && now - other.heard > AGENT_CURSOR_MS) this.#others.delete(client);
				this.#listener?.cursors();
				this.#fadeNext();
			},
			oldest + AGENT_CURSOR_MS + 1 - Date.now(),
		);
	}

	#sendSoon(): void {
		if (this.#closed && !this.#client.pending) return;
		if (this.#sendQueued) return;
		this.#sendQueued = true;
		this.#schedule(() => {
			this.#sendQueued = false;
			void this.#send();
		});
	}

	async #send(): Promise<void> {
		const edit = this.#port.edit;
		if (edit === undefined || this.#resync) return;
		const batch = this.#client.send();
		if (batch === undefined) return;
		try {
			const answer = await edit({ ...batch, mutations: [...batch.mutations] }, this.#context);
			if (answer.kind === "applied") this.#client.answered(batch.seq, answer.counter);
			// Refused on a lineage the client has left: the fold's row remapped the batch already. Refused on the one it
			// is on: either the owner folded, and the fold's row came before this answer (the commit was published first),
			// so the log the reference holds now brings it; or a reopen is needed.
			else if (batch.lineage === this.#client.lineage) {
				this.#client.failed(batch.seq);
				this.#receive(this.#port.log.value);
				// Still on that lineage: the owner doesn't know this client's number (it restarted), which a reopen confirms.
				if (this.#client.lineage === batch.lineage) this.#resync = true;
			}
		} catch (error) {
			// Refused for good: an edit the owner won't take (past the text's bound), or Write withdrawn meanwhile.
			if (isChordError(error) && (error.code === "invalid" || error.code === "forbidden")) {
				const changes = this.#client.refused(batch.seq);
				if (changes !== undefined) this.#listener?.changes(changes);
				this.#listener?.refused(error);
			} else {
				// Sent again with the next log value, once the link is back.
				this.#client.failed(batch.seq);
				return;
			}
		}
		// A resync asked for while the batch was out waited for its answer.
		if (this.#resync) await this.#resyncNow();
		else this.#sendSoon();
	}

	/**
	 * Reads a snapshot and takes it, once no batch is out (its answer decides what the snapshot holds of it). A read that
	 * fails is tried again with the next log value.
	 */
	async #resyncNow(): Promise<void> {
		if (this.#client.sending || this.#closed) return;
		let opened: TextOpened;
		try {
			opened = await this.#port.open({ lineage: this.#client.lineage, client: this.#client.client }, this.#context);
		} catch {
			return;
		}
		if (this.#closed) return;
		this.#resync = false;
		const lineage = this.#client.lineage;
		const at = opened.snapshot.lineage === lineage ? undefined : this.#selectionAt();
		const changes = this.#client.resync(opened);
		if (changes !== undefined) this.#listener?.changes(changes);
		this.#sentSelection = undefined;
		if (at !== undefined) this.#reselect(at, changes);
		if (this.#watch !== undefined) this.#receive(this.#watch.value);
		this.#sendSoon();
	}

	async #sendSelection(): Promise<void> {
		const selection = this.#selection;
		if (this.#closed || selection === null || sameSelection(selection, this.#sentSelection)) return;
		this.#sentSelection = selection;
		await this.#port
			.select({ lineage: this.#client.lineage, client: this.#client.client, selection }, this.#context)
			.catch(() => {
				// Sent again at the next move or refresh.
				this.#sentSelection = undefined;
			});
	}
}

/** Whether `a` and `b` name the same cursors. */
function sameSelection(a: TextSelection, b: TextSelection | null | undefined): boolean {
	return b !== null && b !== undefined && a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3];
}

/** A cursor's ids (see `CursorIds`). */
export type { CursorIds };
