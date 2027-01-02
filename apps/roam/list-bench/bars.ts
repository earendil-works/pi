// The bars above and below the list: which list this is, what the chat does, and what the hands saw. A press notes the
// moment first and looks at the page after the frame.

import { BENCH, scroller } from "./bench.ts";
import type { FakeServer } from "./fake-server.ts";
import { PARAMS } from "./params.ts";
import { COMMIT, mark, send } from "./record.ts";
import { LISTS, PLUG } from "./start.ts";

export function bars(server: FakeServer): void {
	// How much of the window they take, for the list whose page scrolls under them.
	const sizes = new ResizeObserver(() => {
		for (const id of ["top", "foot"] as const)
			document.documentElement.style.setProperty(`--bench-${id}`, `${document.getElementById(id)!.offsetHeight}px`);
	});
	sizes.observe(document.getElementById("top")!);
	sizes.observe(document.getElementById("foot")!);
	const pick = document.getElementById("list") as HTMLSelectElement;
	for (const name of Object.keys(LISTS)) pick.add(new Option(name, name, false, name === PARAMS.list));
	pick.onchange = () => {
		const address = new URL(location.href);
		address.searchParams.set("list", pick.value);
		location.href = address.href;
	};
	document.getElementById("says")!.textContent = [
		`${PARAMS.chat} entries`,
		`answers ${PARAMS.answer}`,
		PARAMS.mix === "mixed" ? "" : PARAMS.mix,
		`code ${PARAMS.code}`,
		PARAMS.after > 0 ? `+${PARAMS.after} min` : "",
		PARAMS.tokens,
		PARAMS.start === "end" ? "" : `starts ${PARAMS.start}`,
		`rows ${PARAMS.rows}`,
		...(["fades", "touch"] as const).map((each) => (PARAMS[each] === "app" ? "" : `${each} ${PARAMS[each]}`)),
		PARAMS.siblings === "new" ? "" : "old sibling rule",
		PARAMS.sheets === "" ? "" : `the app's sheets ${PARAMS.sheets}`,
		PARAMS.letgo === "throw" ? "" : "lets go at rest only",
		PARAMS.layers === "off" ? "" : "row layers",
		PARAMS.answerRows === "one" ? "" : PARAMS.answerRows === "blocks" ? "a row per block" : PLUG?.inside ? (PARAMS.answerRows === "parts" ? "long answers in parts" : "blocks inside an answer") : "AN ANSWER IS ONE ROW: this list draws no blocks inside",
		COMMIT,
	]
		.filter(Boolean)
		.join(" · ");
	const elements = document.getElementById("elements")!;
	const paints = document.getElementById("paints")!;
	let said: string | undefined;
	const count = () => {
		elements.textContent = `${BENCH.elements.toLocaleString("en")} el · ${BENCH.rows} rows`;
		const why = BENCH.painting()?.why;
		paints.hidden = why === undefined;
		paints.textContent = "PAINTS";
		paints.title = why ?? "";
		if (why !== said) mark(why === undefined ? "scroller needn't paint" : "scroller paints", why === undefined ? undefined : { why });
		said = why;
	};
	// Counting walks the whole page: seldom, and never while it is filmed or recorded.
	if (!PARAMS.blink && PARAMS.record === "off") setInterval(count, 3000);
	setTimeout(count, 1500);
	elements.onclick = count;
	button("stream", (self) => {
		if (server.on) server.stop();
		else server.start();
		self.setAttribute("aria-pressed", String(server.on));
	}).setAttribute("aria-pressed", String(server.on));
	button("hour", (self) => {
		const fast = server.speed === PARAMS.speed;
		server.speed = fast ? 60 : PARAMS.speed;
		server.start();
		document.getElementById("stream")!.setAttribute("aria-pressed", "true");
		self.setAttribute("aria-pressed", String(fast));
		// An hour in a minute, then life goes on at its own pace.
		if (fast)
			setTimeout(() => {
				server.speed = PARAMS.speed;
				self.setAttribute("aria-pressed", "false");
			}, 60_000);
	});
	button("longer", () => server.longer(100));
	button("up", () => scroller()?.scrollBy({ top: -3000 }));
	button("end", () => {
		const own = document.querySelector<HTMLElement>("[data-transcript-to-end] button");
		if (own !== null) own.click();
		else scroller()?.scrollTo({ top: 1e9 });
	});
	saw("jumped");
	saw("black");
	words();
}

/** What was pressed last, for the words that follow it. */
let pressed: { readonly what: string; readonly at: number } | undefined;

/**
 * The pencil: a few words of his own, about what he just pressed or about nothing in particular. It lies over the page and is no
 * dialog: neither the list's height nor the style of its rows may change for it.
 */
function words(): void {
	const form = document.getElementById("words") as HTMLFormElement;
	const said = document.getElementById("said") as HTMLTextAreaElement;
	const about = document.getElementById("about")!;
	let of: typeof pressed;
	document.getElementById("pencil")!.addEventListener("click", () => {
		of = pressed;
		about.textContent = of === undefined ? `About “${PARAMS.list}”` : `About “${PARAMS.list}”: ${of.what}, ${Math.round((performance.now() - of.at) / 1000)} s ago`;
		form.hidden = false;
		said.focus({ preventScroll: true });
	});
	document.getElementById("unsaid")!.addEventListener("click", () => {
		form.hidden = true;
	});
	form.addEventListener("submit", async (event) => {
		event.preventDefault();
		const text = said.value.trim();
		if (text === "") return;
		mark("his words", { text, ...(of === undefined ? {} : { about: of }), ...BENCH.now() });
		said.value = "";
		about.textContent = (await send()) ? "Sent, thank you." : "Not sent yet: it goes along once the page reaches its server.";
		pressed = undefined;
		setTimeout(() => {
			if (said.value === "") form.hidden = true;
		}, 1500);
	});
}

function button(id: string, press: (self: HTMLElement) => void): HTMLElement {
	const element = document.getElementById(id)!;
	element.addEventListener("click", () => {
		mark(`button ${id}`);
		press(element);
	});
	return element;
}

/** "It jumped", "it went black": the moment as the finger comes down, the state once nobody waits for a frame. */
function saw(what: "jumped" | "black"): void {
	const element = document.getElementById(what)!;
	const count = element.querySelector("i")!;
	let times = 0;
	element.addEventListener("pointerdown", (event) => {
		const at = event.timeStamp;
		times += 1;
		setTimeout(() => {
			const words = what === "black" ? "it went black" : "it jumped";
			pressed = { what: words, at };
			mark(words, { at, ...BENCH.now() });
			count.textContent = String(times);
			void send();
		}, 50);
	});
}
