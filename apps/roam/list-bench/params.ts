// The address says everything: one page, all by parameter (README.md has the table).

const asked = new URLSearchParams(location.search);

function text<const T extends string>(name: string, known: readonly T[], otherwise: T): T {
	const value = asked.get(name) as T | null;
	return value !== null && known.includes(value) ? value : otherwise;
}

function number(name: string, otherwise: number): number {
	const value = asked.get(name);
	return value === null || value === "" || Number.isNaN(Number(value)) ? otherwise : Number(value);
}

function on(name: string, otherwise: boolean): boolean {
	const value = asked.get(name);
	return value === null ? otherwise : value !== "off" && value !== "0";
}

const film = on("film", false);

/** What the address asks for, with the defaults filled in. */
export const PARAMS = {
	/** The list's file in `lists/`. */
	list: asked.get("list") ?? "1.12",
	/** Entries in the chat as it opens (an entry: a message, an answer, a call's result). */
	chat: number("chat", 1000),
	seed: number("seed", 1),
	/** Characters of each answer streamed; `endless` never ends. */
	answer: asked.get("answer") === "endless" ? Number.POSITIVE_INFINITY : number("answer", 8000),
	/** Characters a second. */
	rate: number("rate", 150),
	/** How much of an answer is there as the page opens: 0 to 1; `off`: no answer is going on. */
	mid: asked.get("mid") === "off" ? undefined : Math.min(1, Math.max(0, number("mid", 0.3))),
	stream: on("stream", true),
	/** Minutes of chatting gone by before the page opens, on top of `chat`. */
	after: number("after", 0),
	/** How much faster than life the chat goes on. */
	speed: number("speed", 1),
	/** Milliseconds from the first rows to the moment inline paths turn into chips. */
	delay: number("delay", 30),
	/** Milliseconds an older page takes. */
	older: number("older", 100),
	/** What answers are made of: mostly words, mostly long code, or some of everything. */
	mix: text("mix", ["mixed", "ordinary", "code"], "mixed"),
	/**
	 * How an answer's code is coloured, as the page's head chose it (the address, else the list's own, else `ahead`). `spans`: as up to
	 * 1.13.0, every coloured word an element; `ahead`: plain far from the reader, coloured before it shows (`code-ahead.ts`);
	 * `plain`: never coloured.
	 */
	code: document.documentElement.dataset.code as "spans" | "ahead" | "plain",
	/** `repeat`: tool call ids come back every few turns, as some models send them. */
	ids: text("ids", ["unique", "repeat"], "unique"),
	/** The colours' form, as the page's head chose it: the address, else the list's own (`plug.ts`), else hex. */
	tokens: document.documentElement.dataset.tokens as "oklch" | "hex",
	/** Where the reader stands once the page is ready: the same row for every list. */
	start: text("start", ["end", "mid", "top"], "end"),
	fades: text("fades", ["app", "off"], "app"),
	touch: text("touch", ["app", "off"], "app"),
	/**
	 * The rows, as the page's head chose them (the address, else the list's own, else `light`): `light`, with few layers (light-rows);
	 * `today`, as before it; `static`, settled rows as bare HTML.
	 */
	rows: document.documentElement.dataset.rows as "light" | "today" | "static",
	/** How Prose spaces its blocks: `plain`, without an `@scope` (light-rows; what light and static rows come with), or `scope`, as Elanor writes it. */
	prose: text("prose", ["plain", "scope"], document.documentElement.dataset.rows === "today" ? "scope" : "plain"),
	/** `old`: with the rule for a going run's icons that had WebKit style rows anew for any row drawn above them (before 2b1f4bfa1b). */
	siblings: text("siblings", ["new", "old"], "new"),
	/** `app`: the style sheets of the app's page too, or some of them by number (`index.html`, app-sheets/). */
	sheets: asked.get("sheets") ?? "",
	/** When raft and what is made of it let far rows go: also while the reader scrolls, or at `rest` only and far later, as the app (`raft-rows.ts`). */
	letgo: text("letgo", ["throw", "rest"], "throw"),
	/**
	 * `blocks`: an answer is one row per Markdown block. `inside`: it stays one row's element, and its blocks in it are what the list draws, layers
	 * and lets sleep (raft, sail and sail-held). `parts`: the same, but only a long answer is cut, and into parts of some blocks each, as light-rows
	 * does it for the app (`answer-parts.ts`): a short one is a row like any other and shares a group with its neighbours.
	 */
	answerRows: text("answerRows", ["one", "blocks", "inside", "parts"], "one"),
	layers: text("layers", ["off", "rows"], "off"),
	bounce: text("bounce", ["app", "contain", "none", "auto"], "app"),
	tickers: on("tickers", false),
	record: text("record", ["off", "light", "full"], "off"),
	ground: asked.get("ground") ?? (film ? "pink" : undefined),
	numbers: on("numbers", film),
	blink: on("blink", film),
	/** A name for the run, in its reports. */
	run: asked.get("run") ?? undefined,
};
