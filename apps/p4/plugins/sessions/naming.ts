// A session named from its first message, on its worker (target §9, "A session's name"; Durable §2.1, §9.3): while
// the server says the session keeps a stand-in name (`OwnAgent.naming`), the worker finds its main conversation's first
// input, as Durable committed it, and hands the server the name it gives (`OwnAgent.name`; the server renames the
// session if its name is still the stand-in, `first-message-name.ts`). Whoever sent the input, by whatever path: a
// person's send, another session's agent's. It follows the main conversation's view (the one follow the transcript's
// readers share, `Followed`) and reads the entries it has not read yet, oldest first, each once, up to the first input;
// a failure throws, and the routine runs again after its backoff, as it does on the worker's next start (an input
// committed before a crash still names the session). The name: the said text (mentions as their words), each run of
// whitespace one space, trimmed, its first 100 characters, never half a surrogate pair (p2's automatic title).

import {
	type Context,
	contribute,
	conversationId,
	type FacetHost,
	INPUT_ENTRY,
	MAIN_CONVERSATION,
	type P4Principal,
	saidParts,
	until,
} from "@earendil-works/p4/v1";
import {
	type Conversation,
	type ConversationView,
	type EntryId,
	type EntryRecord,
	type OpenHarness,
	SessionHarness,
	WorkerRuntime,
} from "@earendil-works/p4/v1/worker";
import { Followed } from "./agent-conversation.ts";
import { OwnAgent } from "./contract.ts";
import { sessionsPlugin } from "./plugin.ts";

/** Serves the naming on `host` (see the file's head). */
export function serveNaming(host: FacetHost<P4Principal>): void {
	contribute(host, sessionsPlugin.id("naming"), (self) => {
		const runtime = self.registry(WorkerRuntime);
		const harnesses = self.registry(SessionHarness);
		const own = self.get(OwnAgent, { session: runtime.value.session });
		// It turns true only at the make, before any worker: once false, nothing more to do.
		self.on(own.naming, async ({ value: naming }, ctx) => {
			if (!naming) return;
			const followed = await ctx.get(Followed, { conversation: MAIN_CONVERSATION });
			let read: EntryId | undefined;
			for (;;) {
				// An entry past the ones read: the view's newest is in its window.
				await until(followed.raw, (view) => newest(view as ConversationView | null) > (read ?? 0), ctx);
				const harness = (await until(harnesses, (open) => open !== undefined && !open.closing, ctx))!;
				let first: FirstInput;
				try {
					first = await firstInput(harness, read, ctx);
				} catch (error) {
					// A read the harness's close refused (a reload, the session's end): the next harness reads on.
					if (harness.closing) continue;
					throw error;
				}
				if (first.kind === "found") {
					// A first input with nothing to say gives `""`: the session keeps its stand-in, and waits no more.
					await own.name({ name: nameFrom(first.said) }, ctx);
					return;
				}
				read = first.read;
			}
		});
	});
}

/** How many characters a name from a first message keeps (p2's). */
export const NAME_MAX = 100;

/** The name `said` gives (see the file's head); `""` when it says nothing. */
export function nameFrom(said: string): string {
	const words = said.replace(/\s+/g, " ").trim();
	if (words.length <= NAME_MAX) return words;
	// A high surrogate at the cut would leave half a character.
	const end = /[\uD800-\uDBFF]/.test(words[NAME_MAX - 1]!) ? NAME_MAX - 1 : NAME_MAX;
	return words.slice(0, end).trimEnd();
}

/** The newest entry's id in `view` (0: none, or no view yet). */
function newest(view: ConversationView | null): number {
	return view?.entries.at(-1)?.id ?? 0;
}

/** What a read of the main conversation found: its first input's said text, or the last entry read without one. */
type FirstInput =
	| { readonly kind: "found"; readonly said: string }
	| { readonly kind: "none"; readonly read: EntryId | undefined };

/** How many entries one read takes. */
const PAGE = 20;

/** A cursor of a conversation's entries (Durable's). */
type Cursor = Parameters<Conversation["entries"]>[2];

/**
 * The main conversation of `harness` after entry `read` (none: from its start): its first input, or the last entry read
 * without one, reading its entries oldest first.
 */
async function firstInput(harness: OpenHarness, read: EntryId | undefined, ctx: Context): Promise<FirstInput> {
	const conversation = await harness.durable.conversation(conversationId(MAIN_CONVERSATION), ctx);
	let last = read;
	if (conversation === undefined) return { kind: "none", read: last };
	// Past `read`: an exclusive bound, the one arithmetic on entry ids Durable allows (spec §9.3).
	const from = read === undefined ? {} : { minEntryId: (read + 1) as EntryId };
	let cursor: Cursor;
	do {
		const page = await conversation.entries({ order: "ascending", ...from }, PAGE, cursor, ctx);
		for (const entry of page.items) {
			if (entry.kind === INPUT_ENTRY) return { kind: "found", said: saidOf(entry) };
			last = entry.id;
		}
		cursor = page.next;
	} while (cursor !== undefined);
	return { kind: "none", read: last };
}

/** Input entry `entry`'s said text: its user message's said block (`saidParts`). */
function saidOf(entry: EntryRecord): string {
	const content = entry.model?.[0]?.content;
	// An input entry's first model message is its user message, always parts (`inputDraft`): the sender block, the said
	// text, the expansions.
	if (content === undefined || typeof content === "string") return "";
	return saidParts<{ readonly type: string; readonly text?: string }>(content, entry)[0]?.text ?? "";
}
