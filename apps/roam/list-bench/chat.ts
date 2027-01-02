// The chat, made from a seed: the same seed and size give the same chat, entry by entry. Entries are Durable's as the
// app's feed sends them (`AgentConversation.entries`), so the app's own model and rows draw them.

import { INPUT_ENTRY, inputDraft } from "@earendil-works/pi-roam/v1/harness";

/** A committed entry, as far as the transcript reads it. */
export type Entry = {
	readonly id: number;
	readonly kind: string;
	readonly data?: unknown;
	readonly model?: readonly unknown[];
};

export type Call = { readonly id: string; readonly name: string; readonly arguments: Record<string, unknown> };

/** The one who writes in the chat, where nobody else is named: its reader. */
const PERSON = { kind: "person", person: "bench-person", name: "Mario" } as never;

/** Random numbers from `seed` (mulberry32): 0 to 1. */
export function random(seed: number): () => number {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

const WORDS =
	"the list keeps its place while older rows come in above and an answer grows below so a reader never loses a line of what they were reading even when the page is busy with something else entirely a build runs in the background tests pass again after the change the worker restarts once and picks up where it was each step writes its result before the next one starts nothing here depends on the order of two calls that run at once the cache drops what nobody asked for in an hour and reads it again when somebody does this fixes the slow start on a cold machine but not the one after an update which has another cause the numbers from last night say the same thing in every run we looked at".split(
		" ",
	);
const PATHS = [
	"src/server.ts",
	"src/list/edges.ts",
	"src/list/gesture.ts",
	"apps/roam/plugins/transcript/rows.ts",
	"apps/roam/docs/sessions.md",
	"docs/install.md",
	"packages/chord/src/host/host.ts",
	"scripts/build.mjs",
	"test/page.test.ts",
	"~/notes/scroll.md",
	"/home/mario/work/app/package.json",
	"src/ui/theme.css",
	"README.md",
	"src/store/index.ts",
	"apps/roam/src/web/reset.css",
];
const NAMES = ["scroller", "entries", "anchor", "view", "height", "offset", "batch", "cursor", "session", "frame", "queue", "token"];
const TYPES = ["number", "string", "boolean", "HTMLElement", "ReadonlyMap<string, Entry>", "Promise<void>", "readonly Row[]"];

/** What answers are made of: up to which share each kind of block goes, how often its code is long, and how long then and else. */
const MIXES = {
	mixed: { paragraph: 0.46, heading: 0.58, list: 0.74, code: 0.9, table: 0.97, long: 0.2, lines: [30, 90], short: [4, 24] },
	ordinary: { paragraph: 0.58, heading: 0.68, list: 0.86, code: 0.94, table: 0.98, long: 0, lines: [0, 0], short: [1, 9] },
	code: { paragraph: 0.28, heading: 0.34, list: 0.42, code: 0.97, table: 0.99, long: 0.7, lines: [40, 140], short: [10, 40] },
} as const;

export type Mix = keyof typeof MIXES;

/** Writes texts from one stream of random numbers. */
export class Writer {
	readonly #next: () => number;
	readonly #mix: (typeof MIXES)[Mix];

	constructor(next: () => number, mix: Mix) {
		this.#next = next;
		this.#mix = MIXES[mix];
	}

	int(from: number, to: number): number {
		return from + Math.floor(this.#next() * (to - from + 1));
	}

	pick<T>(of: readonly T[]): T {
		return of[Math.floor(this.#next() * of.length)]!;
	}

	chance(of: number): boolean {
		return this.#next() < of;
	}

	words(count: number): string {
		const at = this.int(0, WORDS.length - 1);
		return Array.from({ length: count }, (_, n) => WORDS[(at + n) % WORDS.length]).join(" ");
	}

	sentence(rich = true): string {
		const words = this.words(this.int(7, 22)).split(" ");
		if (rich && this.chance(0.35)) words.splice(this.int(1, words.length - 1), 0, `\`${this.pick(PATHS)}\``);
		if (rich && this.chance(0.2)) words.splice(this.int(1, words.length - 1), 0, `\`${this.pick(NAMES)}.${this.pick(NAMES)}()\``);
		if (rich && this.chance(0.15)) words.splice(this.int(1, words.length - 1), 0, `**${this.words(2)}**`);
		if (rich && this.chance(0.06)) words.splice(this.int(1, words.length - 1), 0, `[${this.words(2)}](https://example.com/${this.int(1, 999)})`);
		const text = words.join(" ");
		return `${text[0]!.toUpperCase()}${text.slice(1)}.`;
	}

	paragraph(): string {
		return Array.from({ length: this.int(1, 5) }, () => this.sentence()).join(" ");
	}

	code(lines: number, wide: boolean): string {
		const kind = this.int(0, 4);
		if (kind === 0) {
			const out = Array.from({ length: Math.max(1, Math.round(lines / 3)) }, () =>
				this.pick([
					`git log --oneline -${this.int(3, 40)} -- ${this.pick(PATHS)}`,
					`npm test -- ${this.pick(PATHS)} --name "${this.words(4)}"`,
					`grep -rn "${this.pick(NAMES)}" src | head -${this.int(5, 50)}`,
					`for f in $(ls ${this.pick(NAMES)}); do echo "$f: $(wc -l < "$f")"; done`,
				]),
			);
			return `\`\`\`bash\n${out.join("\n")}\n\`\`\``;
		}
		if (kind === 1) {
			const out = Array.from(
				{ length: lines },
				(_, n) => `\t"${this.pick(NAMES)}${n}": ${this.pick(["true", "null", String(this.int(1, 9999)), `"${this.words(3)}"`])}`,
			);
			return `\`\`\`json\n{\n${out.join(",\n")}\n}\n\`\`\``;
		}
		const out: string[] = [];
		while (out.length < lines) {
			const name = this.pick(NAMES);
			const other = this.pick(NAMES);
			out.push(`/** ${this.sentence(false)} */`);
			out.push(`export function ${name}Of(${other}: ${this.pick(TYPES)}, at = ${this.int(0, 99)}): ${this.pick(TYPES)} {`);
			for (let n = this.int(2, 9); n > 0; n--) {
				const line = this.pick([
					`\tconst ${other}${n} = ${name}.get(at + ${n}) ?? ${this.int(1, 500)};`,
					`\tif (${other} === undefined || ${name}.length > ${this.int(2, 64)}) return ${this.pick(["undefined", "true", "[]"])};`,
					`\t// ${this.sentence(false)}`,
					`\tfor (const each of ${other}.values()) ${name}.add(\`\${each.key}:\${at}\`);`,
				]);
				out.push(wide && n === 2 ? `${line} // ${this.words(24)}` : line);
			}
			out.push(`\treturn ${name}.map((each) => each.${other}).filter(Boolean);`, "}", "");
		}
		return `\`\`\`ts\n${out.slice(0, -1).join("\n")}\n\`\`\``;
	}

	table(): string {
		const columns = this.int(2, 7);
		const row = (cell: () => string) => `| ${Array.from({ length: columns }, cell).join(" | ")} |`;
		return [
			row(() => this.words(this.int(1, 2))),
			row(() => "---"),
			...Array.from({ length: this.int(2, 12) }, () =>
				row(() => this.pick([() => String(this.int(1, 9999)), () => this.words(this.int(1, 5)), () => `\`${this.pick(PATHS)}\``])()),
			),
		].join("\n");
	}

	list(): string {
		const ordered = this.chance(0.3);
		return Array.from({ length: this.int(2, 8) }, (_, n) => {
			const nested = this.chance(0.15) ? `\n   - ${this.sentence()}\n   - ${this.sentence()}` : "";
			return `${ordered ? `${n + 1}.` : "-"} ${this.sentence()}${nested}`;
		}).join("\n");
	}

	/** One Markdown block. */
	block(): string {
		const kind = this.#next();
		const mix = this.#mix;
		if (kind < mix.paragraph) return this.paragraph();
		if (kind < mix.heading) return `## ${this.words(this.int(2, 6))}`;
		if (kind < mix.list) return this.list();
		if (kind < mix.code) {
			const [from, to] = this.chance(mix.long) ? mix.lines : mix.short;
			return this.code(this.int(from, to), this.chance(0.3));
		}
		if (kind < mix.table) return this.table();
		return `> ${this.sentence()}`;
	}

	/** An answer's Markdown, about `length` characters. */
	answer(length: number): string {
		const blocks = [this.paragraph()];
		let held = blocks[0]!.length;
		while (held < length) {
			const block = this.block();
			blocks.push(block);
			held += block.length + 2;
		}
		return blocks.join("\n\n");
	}
}

const USAGE = {
	input: 1200,
	output: 800,
	cacheRead: 30_000,
	cacheWrite: 900,
	totalTokens: 32_900,
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
};

/** An assistant message as pi-ai makes it. */
export function assistant(at: number, text: string, thinking = "", calls: readonly Call[] = []): object {
	return {
		role: "assistant",
		content: [
			...(thinking === "" ? [] : [{ type: "thinking", thinking }]),
			...(text === "" ? [] : [{ type: "text", text }]),
			...calls.map((call) => ({ type: "toolCall", ...call })),
		],
		api: "bench",
		provider: "bench",
		model: "bench-1",
		usage: USAGE,
		stopReason: calls.length > 0 ? "toolUse" : "stop",
		timestamp: at,
	};
}

/** The chat's committed entries and what writes more of them. */
export class Chat {
	readonly entries: Entry[] = [];
	readonly #repeat: boolean;
	readonly #person: typeof PERSON;
	#id = 0;
	#call = 0;
	/** The chat's own clock, in its entries' times only: no two alike. */
	#at = Date.UTC(2027, 0, 1, 6);

	constructor(seed: number, count: number, repeat: boolean, mix: Mix, person = PERSON) {
		this.#repeat = repeat;
		this.#person = person;
		const writer = new Writer(random(seed), mix);
		while (this.entries.length < count) this.#turn(writer);
	}

	time(by = 1000): number {
		this.#at += by;
		return this.#at;
	}

	/** Commits an entry. Ids have holes, as Durable's. */
	commit(kind: string, rest: Pick<Entry, "data" | "model">): Entry {
		this.#id += 3;
		const entry = { id: this.#id, kind, ...rest };
		this.entries.push(entry);
		return entry;
	}

	say(text: string): void {
		const { entry, content } = inputDraft(this.#person, text, []);
		this.commit(INPUT_ENTRY, { data: entry.data, model: [{ role: "user", content, timestamp: this.time() }] });
	}

	callId(): string {
		this.#call += 1;
		return `call_${this.#repeat ? this.#call % 7 : this.#call}`;
	}

	/** A few tool calls of one answer and what each puts out. */
	calls(writer: Writer): { readonly calls: readonly Call[]; readonly outputs: readonly string[] } {
		const calls: Call[] = [];
		const outputs: string[] = [];
		for (let n = writer.int(1, 4); n > 0; n--) {
			const id = this.callId();
			const path = writer.pick(PATHS);
			const lines = (count: number) => Array.from({ length: count }, () => writer.sentence(false)).join("\n");
			switch (writer.int(0, 3)) {
				case 0:
					calls.push({ id, name: "read", arguments: { path } });
					outputs.push(lines(writer.int(5, 60)));
					break;
				case 1:
					calls.push({ id, name: "edit", arguments: { path, edits: [{ oldText: lines(3), newText: lines(4) }] } });
					outputs.push(`Edited ${path}`);
					break;
				default:
					calls.push({ id, name: "bash", arguments: { command: `npm test -- ${path} --name "${writer.words(4)}"` } });
					outputs.push(lines(writer.int(1, 40)));
			}
		}
		return { calls, outputs };
	}

	result(call: Call, output: string): void {
		this.commit("pi.tool-result", {
			data: { diagnostics: [] },
			model: [
				{
					role: "toolResult",
					toolCallId: call.id,
					toolName: call.name,
					content: [{ type: "text", text: output }],
					isError: false,
					durationMs: 840,
					timestamp: this.time(300),
				},
			],
		});
	}

	question(writer: Writer): string {
		return writer.chance(0.25)
			? Array.from({ length: writer.int(2, 5) }, () => writer.paragraph()).join("\n\n")
			: writer.sentence(false);
	}

	/** A whole turn: a message, calls with their thinking and a note now and then, the answer. */
	#turn(writer: Writer): void {
		if (this.entries.length > 100 && writer.chance(0.02))
			this.commit("pi.compaction", {
				data: { reason: "threshold" },
				model: [{ role: "user", content: [{ type: "text", text: writer.answer(1500) }], timestamp: this.time() }],
			});
		this.say(this.question(writer));
		for (let rounds = writer.int(0, 4); rounds > 0; rounds--) {
			const { calls, outputs } = this.calls(writer);
			const note = writer.chance(0.3) ? writer.sentence() : "";
			const thinking = writer.chance(0.6) ? writer.paragraph() : "";
			this.commit("pi.assistant", { model: [assistant(this.time(), note, thinking, calls)] });
			calls.forEach((call, n) => this.result(call, outputs[n]!));
		}
		const size = writer.pick([300, 600, 900, 1500, 2500, 5000]);
		this.commit("pi.assistant", { model: [assistant(this.time(), writer.answer(size))] });
	}
}
