// The web entry of the browser tests (the base bundle): `startPage` with the tests' API modules and React, a core facet
// serving `Panels` and the counter, and a React app: the panels (`useRegistry`; one read switching between `Panels`,
// `Parts` and no registry, each render's value recorded), a draft input (component state an
// in-place reload keeps), a counter held while shown (`useHold`, `useWatch`, `useRefState`), and a note in page state
// (`usePageState`) whose component the "remount" button replaces by another function, as a plugin reload does, a
// greeting in the page's language (`useMessages`), the core facet contributing its catalogs, the page's beats subscribed
// while shown (`useEvents`, its member and label switchable), the server's desk as the page is admitted to it
// (`useLive`, shown on request), the plugins' parts (components), and registry readers mounted on request, each
// reading `Panels` or `Late` on the page's host or a second host of the page, each render and commit logged
// (`useRegistry`'s first render). The page's reports and its client's stop are left on `globalThis` for the tests.

import * as React from "react";
import { createElement as h, useLayoutEffect, useState } from "react";
import * as jsx from "react/jsx-runtime";
import { createRoot } from "react-dom/client";
import { BACKGROUND_CONTEXT } from "../../../../src/context/index.ts";
import * as chord from "../../../../src/index.ts";
import {
	HostProvider,
	useEvents,
	useHold,
	useHost,
	useLive,
	useMessages,
	usePageState,
	useRefState,
	useRegistry,
	useWatch,
} from "../../../../src/react/index.ts";
import { startPage } from "../../../../src/web/index.ts";
import * as webApi from "./api.ts";

const { defineFacet, defineMessages, Translations } = chord;

/** The page's own messages. */
const greetings = defineMessages("test.page", {
	en: { hello: "Hello", count: (n: number) => (n === 1 ? "1 click" : `${n} clicks`) },
	de: { hello: "Hallo", count: (n) => (n === 1 ? "1 Klick" : `${n} Klicks`) },
});

/** What the tests read from the page. */
const probe = globalThis as unknown as {
	loads: number;
	counterState?: () => string | undefined;
	connection?: string;
	errors: chord.ClientError[];
	stop?: () => Promise<void>;
	/** What the beats' listener got, as `label:value`; emits a beat of member `a` or `b`; the beats' controls. */
	beats: string[];
	beat?: (member: "a" | "b", value: number) => void;
	relabel?: (label: string) => void;
	switchBeats?: () => void;
	toggleBeats?: () => void;
	/** Shows the desk (a test's server plugin serves it). */
	showDesk?: () => void;
	/** Each render's registry read of `Switched`, as `which:types` (`none` for no value); switches its registry. */
	registryRenders: string[];
	switchRegistry?: (which: "panels" | "parts" | "none") => void;
	/** Sets the mounted registry readers; each render logs `r <mount> <registry> <host> <value>`, each commit `c <mount>`. */
	readers?: (readers: readonly ReaderSpec[]) => void;
	readerLog: string[];
};

/** A registry reader: its mount (its key), the registry it reads and the host it reads it on. */
type ReaderSpec = { readonly mount: number; readonly R: "panels" | "late"; readonly host: "page" | "other" };
probe.loads = (probe.loads ?? 0) + 1;
probe.errors = [];
probe.beats = [];
probe.registryRenders = [];
probe.readerLog = [];

const core = defineFacet((host, self) => {
	self.contribute(Translations, greetings.translations);
	host.serve(webApi.Panels, { compose: (table) => table.map(({ value }) => value) });
	host.serve(webApi.Parts, { compose: (table) => table.map(({ value }) => value) });
	host.serve(webApi.Beats, (_params, self) => {
		const a = self.events<number>();
		const b = self.events<number>();
		probe.beat = (member, value) => (member === "a" ? a : b).emit(value);
		return { a, b };
	});
	host.serve(webApi.Counter, (_params, self) => {
		const count = self.writable(0);
		return {
			count: self.derive([count], ([value]) => value),
			increment: async () => {
				count.set(count.value + 1);
				return null;
			},
		};
	});
});

function Counter() {
	const ref = useHold(webApi.Counter, {});
	const count = useWatch(ref?.count);
	const state = useRefState(ref);
	probe.counterState = () => ref?.state.value.kind;
	return h(
		"button",
		{
			type: "button",
			id: "count",
			"data-state": state?.kind,
			onClick: () => void ref?.increment(BACKGROUND_CONTEXT),
		},
		String(count ?? "…"),
	);
}

/** An input of the page state at `key`. */
function noteInput(key: string) {
	const [note, setNote] = usePageState(key, "");
	return h("input", {
		id: "note",
		"data-key": key,
		value: note,
		onChange: (event: { target: { value: string } }) => setNote(event.target.value),
	});
}

/** The note's component and the components replacing it: each a new function to React, as a reloaded plugin's. */
const NOTES = [() => noteInput("note"), () => noteInput("note"), () => noteInput("other")];

/**
 * The beats: member `a` or `b` subscribed with a listener recording this render's label; a new label emits a beat of
 * `a` from a layout effect, before the render's passive effects run (the latest listener must get it).
 */
function Beats() {
	const ref = useHold(webApi.Beats, {});
	const [label, setLabel] = useState("first");
	const [member, setMember] = useState<"a" | "b">("a");
	probe.relabel = setLabel;
	probe.switchBeats = () => setMember((value) => (value === "a" ? "b" : "a"));
	useEvents(member === "a" ? ref?.a : ref?.b, ({ value }) => void probe.beats.push(`${label}:${value}`));
	useLayoutEffect(() => {
		if (label !== "first") probe.beat?.("a", 1);
	}, [label]);
	return h("span", { id: "beats", "data-member": member, "data-state": ref?.state.value.kind }, label);
}

/**
 * The server's desk while it is live: its text, whether `write` is granted, and a click that writes when it is
 * (nothing for a reader).
 */
function Desk() {
	const live = useLive(useHold(webApi.Desk, {}));
	const text = useWatch(live?.text);
	return h(
		"button",
		{
			type: "button",
			id: "desk",
			// What `useLive` returned, in this render.
			"data-mode": live === undefined ? "none" : live.write !== undefined ? "editor" : "reader",
			onClick: () => void live?.write?.("edited", BACKGROUND_CONTEXT),
		},
		text ?? "",
	);
}

/**
 * One `useRegistry` call whose registry switches between `Panels`, `Parts` and none: each render's value recorded as
 * `which:types` (the types of its values; `none` for no value), so a value of the registry before is seen.
 */
function Switched() {
	const [which, setWhich] = useState<"panels" | "parts" | "none">("panels");
	probe.switchRegistry = setWhich;
	const R = which === "panels" ? webApi.Panels : which === "parts" ? webApi.Parts : undefined;
	// Registries are invariant: one call reads either, as their common shape.
	const value = useRegistry(R as chord.Registry<unknown, readonly unknown[]> | undefined);
	probe.registryRenders.push(`${which}:${value === undefined ? "none" : value.map((each) => typeof each).join()}`);
	return null;
}

/** A second host of the page serving `Panels` with `Other`: a reader moved to it never shows the page host's value. */
const otherHost = chord.createHost({ onError: () => {} });
void otherHost.load(
	[
		{
			name: "@test/other",
			facet: defineFacet((host, self) => {
				host.serve(webApi.Panels, { compose: (table) => table.map(({ value }) => value) });
				self.contribute(webApi.Panels, "Other");
			}),
		},
	],
	BACKGROUND_CONTEXT,
);

/** Reads its registry, logging each render's value (`none` for no value) and each commit. */
function Reader(props: { readonly spec: ReaderSpec }) {
	const { mount, R, host } = props.spec;
	const value = useRegistry(R === "panels" ? webApi.Panels : webApi.Late);
	probe.readerLog.push(`r ${mount} ${R} ${host} ${value === undefined ? "none" : value.join("+")}`);
	useLayoutEffect(() => void probe.readerLog.push(`c ${mount}`));
	return null;
}

/** The readers the test asks for, each under the host it names. */
function Readers() {
	const pageHost = useHost();
	const [readers, setReaders] = useState<readonly ReaderSpec[]>([]);
	probe.readers = setReaders;
	return h(
		"div",
		null,
		...readers.map((spec) =>
			h(HostProvider, { key: spec.mount, host: spec.host === "page" ? pageHost : otherHost }, h(Reader, { spec })),
		),
	);
}

/** The greeting, in the page's language. */
function Greeting() {
	const { t, locale } = useMessages(greetings);
	return h("p", { id: "greeting", "data-locale": locale }, `${t("hello")}, ${t("count", 2)}`);
}

function App() {
	const panels = useRegistry(webApi.Panels) ?? [];
	const parts = useRegistry(webApi.Parts) ?? [];
	const [draft, setDraft] = useState("");
	const [shown, setShown] = useState(true);
	const [note, setNote] = useState(0);
	const [beats, setBeats] = useState(true);
	const [desk, setDesk] = useState(false);
	probe.toggleBeats = () => setBeats((value) => !value);
	probe.showDesk = () => setDesk(true);
	return h(
		"div",
		null,
		h("ul", { id: "panels" }, ...panels.map((panel) => h("li", { key: panel, className: "panel" }, panel))),
		// `Parts` holds components (its values are typed loosely: the API module declares no React types).
		h("div", { id: "parts" }, ...parts.map((part, index) => h(part as () => React.ReactNode, { key: index }))),
		h("input", {
			id: "draft",
			value: draft,
			onChange: (event: { target: { value: string } }) => setDraft(event.target.value),
		}),
		h("button", { type: "button", id: "toggle", onClick: () => setShown((value) => !value) }, "toggle"),
		shown ? h(Counter) : null,
		h("button", { type: "button", id: "remount", onClick: () => setNote((value) => value + 1) }, "remount"),
		h(NOTES[note % NOTES.length]!),
		h(Greeting),
		h(Switched),
		h(Readers),
		beats ? h(Beats) : null,
		desk ? h(Desk) : null,
	);
}

/**
 * Starts the page (Chord's package is free of side effects for bundlers: the entry calls this), with `options` among
 * `startPage`'s (`themes: false`).
 */
export function start(options: { readonly themes?: false } = {}): void {
	const started = startPage({
		...options,
		connect: () => new WebSocket(`${location.origin.replace(/^http/, "ws")}/chord`),
		modules: { "@test/app/v1": chord, "@test/app/v1/web": webApi, react: React, "react/jsx-runtime": jsx },
		core: [{ name: "@test/core", facet: core }],
		onConnection: (state) => {
			probe.connection = state;
		},
		render: (host) => createRoot(document.getElementById("root")!).render(h(HostProvider, { host }, h(App))),
		onError: (error) => {
			probe.errors.push(error);
			console.error("chord page:", error.kind);
		},
	});
	void started.then((client) => {
		probe.stop = () => client.stop(BACKGROUND_CONTEXT);
	});
}
