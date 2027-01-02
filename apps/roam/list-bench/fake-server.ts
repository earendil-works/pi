// The chat's server, in the page: it hands out the newest entries, older pages after a delay, and goes on chatting: a
// message, a run with thinking and tool calls, an answer written letter by letter every 100 ms (Durable's pace), a pause.

import { assistant, type Call, Chat, type Entry, type Mix, random, Writer } from "./chat.ts";

/** Milliseconds between two values of the feed while something is written, as Durable's `partialIntervalMs`. */
const BEAT = 100;
const WINDOW = 50;

type Options = {
	readonly seed: number;
	readonly chat: number;
	readonly repeat: boolean;
	readonly mix: Mix;
	readonly answer: number;
	readonly rate: number;
	readonly mid: number | undefined;
	readonly stream: boolean;
	readonly after: number;
	readonly older: number;
	/** The whole chat in the first value: nothing older to ask for. */
	readonly all: boolean;
	/** Who writes the messages (`inputDraft`'s author); none: the bench's reader. */
	readonly person?: never;
};

/** A watch's listener, as the app's model gives one. */
type Listener = (call: { kind: "value"; value: unknown }) => Promise<void>;
type Query = { minEntry?: number; maxEntry?: number; order?: "ascending" | "descending"; limit: number };
type Live = {
	run?: object;
	generation?: { attempt: number; message: object };
	tools?: readonly { callId: string; name: string; status: string; output?: string }[];
};
export type Mark = (what: string, more?: object) => void;

export class FakeServer {
	speed = 1;
	readonly chat: Chat;
	readonly #options: Options;
	readonly #mark: Mark;
	#live: Live = {};
	#from: number;
	#turns = 0;
	#script: Generator<number, void, void> | undefined;
	/** The script's time not used yet, and whether it goes on with the next turn by itself. */
	#owed = 0;
	#on = false;
	#written = 0;
	#timer: ReturnType<typeof setInterval> | undefined;
	#listener: Listener | undefined;

	constructor(options: Options, mark: Mark) {
		this.#options = options;
		this.#mark = mark;
		this.chat = new Chat(options.seed, options.chat, options.repeat, options.mix, options.person);
		if (options.after > 0) {
			this.#on = true;
			this.#advance(options.after * 60_000);
			this.#finish();
		}
		this.#on = false;
		if (options.stream && options.mid !== undefined) {
			this.#script = this.#turn();
			// To the middle of the answer: everything before its text, then the share of it asked for.
			while (this.#live.generation === undefined || this.#written === 0) this.#script.next();
			const upTo = options.mid * (Number.isFinite(options.answer) ? options.answer : 8000);
			while (this.#written < upTo) this.#script.next();
		}
		this.#from = options.all ? 0 : Math.max(0, this.chat.entries.length - WINDOW);
		if (options.stream) this.start();
	}

	get busy(): boolean {
		return this.#live.run !== undefined;
	}

	/** How many turns were begun. */
	get turns(): number {
		return this.#turns;
	}

	/** Whether an answer or a thought is being written. */
	get writing(): boolean {
		return this.#live.generation !== undefined;
	}

	/** How much of the turn's answer stands. */
	get written(): number {
		return this.writing ? this.#written : 0;
	}

	get on(): boolean {
		return this.#on;
	}

	/** Chats on until `stop`. */
	start(): void {
		if (this.#on) return;
		this.#on = true;
		this.#timer ??= setInterval(() => {
			this.#advance(BEAT * this.speed);
			this.#publish();
		}, BEAT);
	}

	/** Ends the run where it stands: the answer as far as it is written is its answer. */
	stop(): void {
		this.#on = false;
		clearInterval(this.#timer);
		this.#timer = undefined;
		this.#finish();
		this.#publish();
	}

	/** Adds `count` entries at once, as a tab coming back to a chat that went on without it. */
	longer(count: number): void {
		const was = this.#on;
		const upTo = this.chat.entries.length + count;
		this.#finish();
		this.#on = true;
		while (this.chat.entries.length < upTo) this.#advance(1000);
		this.#on = was;
		this.#publish();
	}

	/** The feed as the app's model takes it (`FeedRef`). */
	readonly feed = {
		view: {
			watch: async () => ({
				value: this.#view(),
				start: (listener: Listener) => {
					this.#listener = listener;
				},
				stop: async () => {
					this.#listener = undefined;
				},
			}),
		},
		entries: async (query: Query) => {
			this.#mark("older asked", { upTo: query.maxEntry });
			if (this.#options.older > 0) await new Promise((done) => setTimeout(done, this.#options.older));
			const { minEntry = 0, maxEntry = Number.POSITIVE_INFINITY, order = "descending", limit } = query;
			const held = this.chat.entries.filter(({ id }) => id >= minEntry && id <= maxEntry);
			const page = order === "descending" ? held.slice(-limit) : held.slice(0, limit);
			this.#mark("older here", { entries: page.length });
			return { items: page, more: page.length < held.length };
		},
		image: async () => new Uint8Array(),
	};

	#view(): object {
		const { entries } = this.chat;
		if (!this.#options.all && entries.length - this.#from > 2 * WINDOW) this.#from = entries.length - WINDOW;
		const before = entries[this.#from - 1]?.id;
		return {
			conversation: { id: 1 },
			entries: entries.slice(this.#from) as readonly Entry[],
			...(before === undefined ? {} : { before }),
			docs: { "pi.live": this.#live, "pi.inbox": NO_INBOX },
		};
	}

	#publish(): void {
		void this.#listener?.({ kind: "value", value: this.#view() });
	}

	#set(next: Live): void {
		if ((next.run === undefined) !== (this.#live.run === undefined)) this.#mark(next.run === undefined ? "run ends" : "run starts");
		this.#live = next;
	}

	#advance(by: number): void {
		this.#owed += by;
		while (this.#owed > 0) {
			if (this.#script === undefined) {
				if (!this.#on) break;
				this.#script = this.#turn();
			}
			const step = this.#script.next();
			if (step.done) this.#script = undefined;
			else this.#owed -= step.value;
		}
		if (this.#owed < -60_000) this.#owed = 0;
	}

	/** Takes the turn going on to its end, an answer cut where it is. */
	#finish(): void {
		const script = this.#script;
		this.#script = undefined;
		this.#owed = 0;
		if (script === undefined) return;
		script.return();
	}

	/** One turn, answering after each step how long it takes. Returned early, it commits what it has. */
	*#turn(): Generator<number, void, void> {
		const { chat } = this;
		const { seed, answer, rate, mix } = this.#options;
		const writer = new Writer(random(seed * 100_003 + this.#turns++), mix);
		const run = { taskId: this.#turns, inputs: [], turns: 0 };
		let open: { text: string; thinking: string; at: number } | undefined;
		this.#written = 0;
		chat.say(chat.question(writer));
		try {
			this.#set({ run });
			yield 900;
			for (let rounds = writer.int(1, 4); rounds > 0; rounds--) {
				const at = chat.time();
				const thinking = writer.paragraph();
				for (let shown = 0; shown < thinking.length; ) {
					shown += Math.ceil((rate * 3 * BEAT) / 1000);
					this.#set({ run, generation: { attempt: 1, message: assistant(at, "", thinking.slice(0, shown)) } });
					yield BEAT;
				}
				const { calls, outputs } = chat.calls(writer);
				chat.commit("pi.assistant", { model: [assistant(at, "", thinking, calls)] });
				const slot = (call: Call, output: string) => ({ callId: call.id, name: call.name, status: "running", output });
				for (let part = 1; part <= 8; part++) {
					this.#set({
						run,
						tools: calls.map((call, n) => slot(call, outputs[n]!.slice(0, (outputs[n]!.length * part) / 8))),
					});
					yield 2 * BEAT;
				}
				calls.forEach((call, n) => chat.result(call, outputs[n]!));
				this.#set({ run });
				yield 400;
			}
			const endless = !Number.isFinite(answer);
			let text = writer.answer(endless ? 8000 : answer);
			open = { text: "", thinking: "", at: chat.time() };
			this.#mark("answer starts");
			while (this.#written < text.length) {
				this.#written += Math.ceil((rate * BEAT) / 1000);
				if (endless && this.#written > text.length - 2000) text += `\n\n${writer.answer(8000)}`;
				open = { ...open, text: text.slice(0, this.#written) };
				this.#set({ run, generation: { attempt: 1, message: assistant(open.at, open.text) } });
				yield BEAT;
			}
			this.#mark("answer ends");
		} finally {
			if (open !== undefined && open.text !== "") chat.commit("pi.assistant", { model: [assistant(open.at, open.text)] });
			else chat.commit("pi.assistant", { model: [assistant(chat.time(), "Stopped there.")] });
			this.#set({});
		}
		yield 3000;
	}
}

const NO_INBOX = { items: [] };
