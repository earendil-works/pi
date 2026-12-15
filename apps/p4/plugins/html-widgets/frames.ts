// A widget's open frames and code run in one of them, on the server: `WidgetFrame` served, and one host-wide hub
// behind it (`OpenFrames`). Each frame a widget's view loads holds a `WidgetFrame` with an id of its own; Chord's
// presence (`host.references`) lists the holds, so a closed tab or a dropped link takes a frame out in that batch, and a
// frame says `closed` as it unmounts, which takes it out before its hold's linger ends. A frame is listed from its first
// report (`seen`: its size, whether it is in front) on. Nothing is stored: what frames said of themselves and the asks
// waiting for an answer live in memory, kept only for frames still held.
//
// `run` puts an ask on the frame's `asks`; the frame runs it and answers through `answer`, which settles the waiting
// call; a frame that doesn't answer in time (a tab asleep) or closes settles it as an error.

import {
	type Admission,
	type Admit,
	allow,
	arr,
	constant,
	deny,
	type EpochMs,
	epochNow,
	type FacetHost,
	int,
	map,
	method,
	obj,
	opt,
	type P4Principal,
	type Presence,
	str,
	uuidv7,
} from "@earendil-works/p4/v1";
import { callerKey, callerOfPrincipal, Gives } from "@earendil-works/p4/v1/server";
import {
	FrameAnswer,
	FrameAsk,
	FrameRow,
	FrameSeen,
	RUN_WAIT_MS,
	RunAnswer,
	WidgetFrame,
	WidgetKind,
} from "./contract.ts";
import { htmlWidgetsPlugin } from "./plugin.ts";

/** Every widget's open frames and the asks waiting in them, by widget and by frame (see the file's head). */
export const OpenFrames = htmlWidgetsPlugin.local("open-frames", {
	version: 1,
	params: {},
	members: {
		/** The open frames of each widget, by widget id, in the order their holds came. */
		byWidget: map(arr(FrameRow)),
		/** The asks waiting in each frame, by frame id. */
		asks: map(arr(FrameAsk)),
		/** Frame `frame`'s size and whether it is in front. */
		seen: method(obj({ frame: str(), seen: FrameSeen })),
		/** Frame `frame` closed: it is listed no more, and its asks are answered as errors. */
		closed: method(obj({ frame: str() })),
		/** Runs `code` in frame `frame` of widget `widget`; answers what it returned or threw. */
		run: method(obj({ widget: str(), frame: str(), code: str(), waitMs: opt(int()) }), RunAnswer),
		/** Frame `frame`'s answer to one of its asks. */
		answer: method(obj({ frame: str(), answer: FrameAnswer })),
	},
});

/** What a frame said of itself, and since when it is listed (its first report). */
type Said = { readonly seen: FrameSeen; readonly since: EpochMs };

/** An ask waiting for its frame's answer. */
type Waiting = { readonly frame: string; readonly settle: (answer: RunAnswer) => void };

/** The rows of each widget as last told, kept while unchanged (`byWidget`'s answer). */
type ByWidget = Record<string, FrameRow[]>;

/** Serves `OpenFrames` and `WidgetFrame` on `host`. */
export function serveOpenFrames(host: FacetHost<P4Principal>): void {
	host.serve(OpenFrames, (_params, self) => {
		// Kept only for frames still held: each change of the holds drops the rest (`byWidget`).
		const said = new Map<string, Said>();
		const closed = new Set<string>();
		// A change of what frames said: `byWidget` reads the maps again.
		const changed = self.writable(0);
		const asks = self.writable<Readonly<Record<string, readonly FrameAsk[]>>>({});
		const waiting = new Map<string, Waiting>();
		const references = host.references(WidgetFrame);
		let last: ByWidget = {};
		const settle = (id: string, answer: RunAnswer) => {
			const ask = waiting.get(id);
			if (ask === undefined) return;
			waiting.delete(id);
			const left = (asks.value[ask.frame] ?? NO_ASKS).filter((row) => row.id !== id);
			const { [ask.frame]: _settled, ...rest } = asks.value;
			asks.set(left.length === 0 ? rest : { ...rest, [ask.frame]: left });
			ask.settle(answer);
		};
		const listed = (widget: string, frame: string) =>
			!closed.has(frame) &&
			said.has(frame) &&
			references.value.some(({ params }) => params.widget === widget && params.frame === frame);
		return {
			byWidget: self.derive([references, changed], ([held]) => {
				last = byWidget(held, said, closed, last);
				return last;
			}),
			// Cast: the map's rows are read-only here; Chord's map takes them as they are.
			asks: self.derive([asks], ([by]) => by as Record<string, FrameAsk[]>),
			seen: async ({ frame, seen }) => {
				const before = said.get(frame);
				if (before !== undefined && sameSeen(before.seen, seen)) return null;
				said.set(frame, { seen, since: before?.since ?? epochNow() });
				changed.set(changed.value + 1);
				return null;
			},
			closed: async ({ frame }) => {
				closed.add(frame);
				for (const [id, ask] of waiting)
					if (ask.frame === frame) settle(id, { ok: false, error: "html-widgets: the frame closed" });
				changed.set(changed.value + 1);
				return null;
			},
			run: ({ widget, frame, code, waitMs }) => {
				if (!listed(widget, frame))
					return Promise.resolve({ ok: false, error: `html-widgets: no open frame ${frame} of this widget` });
				const id = uuidv7();
				return new Promise<RunAnswer>((resolve) => {
					const timer = setTimeout(
						() => settle(id, { ok: false, error: "html-widgets: the frame did not answer in time" }),
						waitMs ?? RUN_WAIT_MS,
					);
					waiting.set(id, {
						frame,
						settle: (answer) => {
							clearTimeout(timer);
							resolve(answer);
						},
					});
					asks.set({ ...asks.value, [frame]: [...(asks.value[frame] ?? NO_ASKS), { id, code }] });
				});
			},
			answer: async ({ frame, answer }) => {
				// Only the frame that was asked settles its ask.
				if (waiting.get(answer.id)?.frame === frame) settle(answer.id, answerOf(answer));
				return null;
			},
		};
	});
	host.serve(
		WidgetFrame,
		({ frame }, _principal, _admitted, self) => {
			const hub = self.get(OpenFrames, {});
			return {
				asks: self.derive([hub.asks], ([by]) => by[frame] ?? NO_ASKS),
				seen: (seen, ctx) => hub.seen({ frame, seen }, ctx),
				answer: (answer, ctx) => hub.answer({ frame, answer }, ctx),
				closed: (ctx) => hub.closed({ frame }, ctx),
			};
		},
		{ admit: reader },
	);
}

const NO_ASKS: FrameAsk[] = [];

/** A frame's answer as `run` answers it: the value its JSON text says, or its error. */
function answerOf(answer: FrameAnswer): RunAnswer {
	if (!answer.ok) return { ok: false, error: answer.error };
	if (answer.json === undefined) return { ok: true, value: null };
	try {
		return { ok: true, value: JSON.parse(answer.json) };
	} catch {
		// Trust boundary: the frame's text comes from the person's page.
		return { ok: false, error: "html-widgets: the frame answered no JSON" };
	}
}

/** Whether two reports say the same. */
function sameSeen(a: FrameSeen, b: FrameSeen): boolean {
	return a.width === b.width && a.height === b.height && a.visible === b.visible;
}

/**
 * The listed frames by widget (`held`: one per hold; a person's that reported and didn't close), each widget's rows from
 * `previous` while they are the same; drops what `said` and `closed` keep of frames no longer held.
 */
function byWidget(
	held: readonly Presence<typeof WidgetFrame, P4Principal>[],
	said: Map<string, Said>,
	closed: Set<string>,
	previous: ByWidget,
): ByWidget {
	const present = new Set<string>();
	const grouped: ByWidget = {};
	for (const { params, principal } of held) {
		present.add(params.frame);
		const own = said.get(params.frame);
		if (principal?.kind !== "person" || own === undefined || closed.has(params.frame)) continue;
		const row: FrameRow = {
			frame: params.frame,
			by: callerOfPrincipal(principal),
			name: principal.name,
			version: params.version,
			...own.seen,
			since: own.since,
		};
		const rows = grouped[params.widget];
		if (rows === undefined) grouped[params.widget] = [row];
		else rows.push(row);
	}
	for (const frame of said.keys()) if (!present.has(frame)) said.delete(frame);
	for (const frame of closed) if (!present.has(frame)) closed.delete(frame);
	const next: ByWidget = {};
	for (const [widget, rows] of Object.entries(grouped)) {
		const kept = previous[widget];
		next[widget] = kept !== undefined && sameRows(kept, rows) ? kept : rows;
	}
	return next;
}

/** Whether two widgets' rows say the same, in the same order. */
function sameRows(a: readonly FrameRow[], b: readonly FrameRow[]): boolean {
	return a.length === b.length && a.every((row, i) => sameRow(row, b[i]!));
}

/** Whether two rows say the same. */
function sameRow(a: FrameRow, b: FrameRow): boolean {
	return a.frame === b.frame && a.version === b.version && a.name === b.name && a.since === b.since && sameSeen(a, b);
}

const OPEN: Admission<Record<string, never>> = allow({});

const NO_READ: Admission<never> = deny("html-widgets: no access to this widget");

/**
 * `WidgetFrame`'s admission: a person who may read the widget where they see it (live: a thing of the widget kind they
 * are let in on with Read, or Write which gives it); nobody else.
 */
const reader: Admit<typeof WidgetFrame, P4Principal> = ({ workspace, widget }, principal, self) => {
	if (principal.kind !== "person") return constant(NO_READ);
	const { answers } = self.get(Gives, { workspace, callerKey: callerKey(principal) });
	// Own keys only: a widget id is no key of the object's prototype.
	return self.derive([answers], ([given]) => {
		const answer = Object.hasOwn(given, widget) ? given[widget] : undefined;
		const reads = answer?.ticks.includes("read") === true || answer?.ticks.includes("write") === true;
		return answer?.kind === WidgetKind.name && reads ? OPEN : NO_READ;
	});
};
