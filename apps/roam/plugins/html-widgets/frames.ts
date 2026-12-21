// A widget's open frames and code run in one of them, on the server: `WidgetFrame` served, and one host-wide hub
// behind it (`OpenFrames`). Each frame a widget's view loads holds a `WidgetFrame` with an id of its own; Chord's
// presence (`host.references`) lists the holds, so a closed tab or a dropped link takes a frame out in that batch, and a
// frame says `closed` as it unmounts, which takes it out before its hold's linger ends. A frame is listed from its first
// report (`seen`: its size, whether it is in front) on. Nothing is stored: what frames said of themselves and the asks
// waiting for an answer live in memory, kept only for frames still held.
//
// The view mints a frame's id, so an id is no identity by itself: the first report claims it for the widget and the
// person whose hold made it (`Claim`), and every later report, answer, end and ask of that id is that hold's only. A
// hold of the same id for another widget or person is refused, and gets no asks.
//
// A frame's live value for the others (`pi.presence.set`) is kept by widget and frame, beside what it said of itself,
// and goes with it; each widget's values are their own object, so a change of one widget's leaves every other's as it
// was (`WidgetKind.present` derives from them unchanged).
//
// `run` puts an ask on the frame's `asks`; the frame runs it and answers through `answer`, which settles the waiting
// call. A frame that doesn't answer in time (a tab asleep), closes or loses its hold settles it as an error, and so does
// a Stop of the call; an ending hub settles what still waits.

import {
	type Admission,
	type Admit,
	allow,
	arr,
	type CallerKey,
	constant,
	deny,
	type EpochMs,
	epochNow,
	type FacetHost,
	forbidden,
	int,
	invalid,
	type JsonValue,
	map,
	method,
	obj,
	opt,
	type PiRoamPrincipal,
	type Presence,
	type Schema,
	str,
	unknown,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import { callerKey, callerOfPrincipal, Gives } from "@earendil-works/pi-roam/v1/server";
import {
	type AskId,
	FrameAnswer,
	FrameAsk,
	FrameId,
	FrameRow,
	FrameSeen,
	RUN_WAIT_MS,
	RunAnswer,
	WidgetFrame,
	WidgetId,
	WidgetKind,
} from "./contract.ts";
import { sameSeen } from "./own.ts";
import { htmlWidgetsPlugin } from "./plugin.ts";

/** Who a frame's report, answer or end comes from: the widget and the person of the hold that calls (its factory's). */
const FrameCaller = { widget: WidgetId, frame: FrameId, owner: str<CallerKey>() };

/** Every widget's open frames and the asks waiting in them, by widget and by frame (see the file's head). */
export const OpenFrames = htmlWidgetsPlugin.local("open-frames", {
	// 2: `claims`, `values` and `present`.
	version: 2,
	params: {},
	members: {
		/** The open frames of each widget, by widget id, in the order their holds came. */
		byWidget: map(arr(FrameRow)),
		/** The asks waiting in each frame, by frame id: only the hold of the frame's claim gets them (`asksOf`). */
		asks: map(arr(FrameAsk)),
		/** Each claimed frame's widget and person, by frame id. */
		claims: map(obj({ widget: WidgetId, owner: str<CallerKey>() })),
		/** Each widget's frames' live values (`pi.presence.set`), by widget id, then frame id. */
		values: map(map(unknown() as Schema<JsonValue>)),
		/** A frame's live value for the others; `null` clears it. Only its claiming hold's, once it reported. */
		present: method(obj({ ...FrameCaller, value: unknown() as Schema<JsonValue> })),
		/** A frame's size and whether it is in front; its first report claims its id. */
		seen: method(obj({ ...FrameCaller, seen: FrameSeen })),
		/** A frame closed: it is listed no more, and its asks are answered as errors. */
		closed: method(obj(FrameCaller)),
		/** Runs `code` in frame `frame` of widget `widget`; answers what it returned or threw. */
		run: method(obj({ widget: WidgetId, frame: FrameId, code: str(), waitMs: opt(int()) }), RunAnswer),
		/** A frame's answer to one of its asks. */
		answer: method(obj({ ...FrameCaller, answer: FrameAnswer })),
	},
});

/** Whose a frame id is: the widget and the person of the hold that reported it first. */
type Claim = { readonly widget: WidgetId; readonly owner: CallerKey };

/** What a frame said of itself, and since when it is listed (its first report). */
type Said = { readonly seen: FrameSeen; readonly since: EpochMs };

/** An ask waiting for its frame's answer. */
type Waiting = { readonly frame: FrameId; readonly settle: (answer: RunAnswer) => void };

/** The rows of each widget as last told, kept while unchanged (`byWidget`'s answer). */
type ByWidget = Record<string, FrameRow[]>;

/** The asks of each frame (`asks`'s value). */
type AsksByFrame = Readonly<Record<string, readonly FrameAsk[]>>;

/** Each widget's frames' live values (`values`' value): one object per widget, replaced when one of its own changes. */
type ValuesByWidget = Readonly<Record<string, Readonly<Record<string, JsonValue>>>>;

/** No ask: a frame's `asks` while none waits. */
const NO_ASKS: FrameAsk[] = [];

/** Serves `OpenFrames` and `WidgetFrame` on `host`. */
export function serveOpenFrames(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(OpenFrames, (_params, self) => {
		// Kept only for frames still held: each change of the holds drops the rest (`gone`).
		const claims = new Map<FrameId, Claim>();
		const said = new Map<FrameId, Said>();
		const closed = new Set<FrameId>();
		// A change of what frames said or who claimed them: `byWidget` and `claims` read the maps again.
		const changed = self.writable(0);
		const asks = self.writable<AsksByFrame>({});
		const values = self.writable<ValuesByWidget>({});
		/** Widget `widget`'s values with frame `frame`'s set to `value` (`null`: gone); the same object when unchanged. */
		const setValue = (widget: WidgetId, frame: FrameId, value: JsonValue) => {
			if (ended) return;
			const own = Object.hasOwn(values.value, widget) ? values.value[widget]! : {};
			if (value === null && !Object.hasOwn(own, frame)) return;
			const { [frame]: _before, ...rest } = own;
			const next = value === null ? rest : { ...rest, [frame]: value };
			const { [widget]: _widget, ...others } = values.value;
			values.set(Object.keys(next).length === 0 ? others : { ...others, [widget]: next });
		};
		const waiting = new Map<AskId, Waiting>();
		const references = host.references(WidgetFrame);
		// Set as the hub's attempt ends: its writables are sealed then, so settling publishes nothing more.
		let ended = false;
		let last: ByWidget = {};
		const touch = () => changed.set(changed.value + 1);
		const settle = (id: AskId, answer: RunAnswer) => {
			const ask = waiting.get(id);
			if (ask === undefined) return;
			waiting.delete(id);
			if (!ended) asks.set(withoutAsk(asks.value, ask.frame, id));
			ask.settle(answer);
		};
		const settleFrame = (frame: FrameId, error: string) => {
			for (const [id, ask] of waiting) if (ask.frame === frame) settle(id, { ok: false, error });
		};
		/** Refuses a call from a hold that isn't the one its frame's claim names. */
		const claimed = ({ widget, frame, owner }: { widget: WidgetId; frame: FrameId; owner: CallerKey }) => {
			const claim = claims.get(frame);
			if (claim !== undefined && (claim.widget !== widget || claim.owner !== owner)) {
				throw forbidden("html-widgets: this frame id is another hold's");
			}
			return claim;
		};
		/** Whether frame `frame` of `widget` is open: claimed for it, reported, not closed, and its claim's hold held. */
		const listed = (widget: WidgetId, frame: FrameId) => {
			const claim = claims.get(frame);
			return (
				claim?.widget === widget &&
				!closed.has(frame) &&
				said.has(frame) &&
				references.value.some((held) => heldBy(held, frame, claim))
			);
		};
		// A hold that went (a closed tab, a dropped link, Read withdrawn) settles its frame's asks at once and is
		// forgotten: the listing alone would only drop it when next read.
		self.on(references, ({ value: held }) => {
			let dropped = false;
			for (const [frame, claim] of claims) {
				if (held.some((one) => heldBy(one, frame, claim))) continue;
				settleFrame(frame, "html-widgets: the frame closed");
				setValue(claim.widget, frame, null);
				claims.delete(frame);
				said.delete(frame);
				closed.delete(frame);
				dropped = true;
			}
			if (dropped) touch();
		});
		self.open(
			async () => null,
			() => {
				ended = true;
				for (const id of [...waiting.keys()])
					settle(id, { ok: false, error: "html-widgets: the server went away" });
			},
		);
		return {
			byWidget: self.derive([references, changed], ([held]) => {
				last = byWidget(held, claims, said, closed, last);
				return last;
			}),
			// Cast: the map's rows are read-only here; Chord's map takes them as they are.
			asks: self.derive([asks], ([by]) => by as Record<string, FrameAsk[]>),
			claims: self.derive([changed], () => Object.fromEntries(claims)),
			// Cast: the values are read-only here; Chord's map takes them as they are.
			values: self.derive([values], ([by]) => by as Record<string, Record<string, JsonValue>>),
			present: async ({ value, ...caller }) => {
				// A frame not claimed yet (no report) has nobody to show it to.
				if (claimed(caller) === undefined || closed.has(caller.frame)) return null;
				setValue(caller.widget, caller.frame, value);
				return null;
			},
			seen: async ({ widget, frame, owner, seen }) => {
				if (claimed({ widget, frame, owner }) === undefined) claims.set(frame, { widget, owner });
				const before = said.get(frame);
				if (before !== undefined && sameSeen(before.seen, seen)) return null;
				said.set(frame, { seen, since: before?.since ?? epochNow() });
				touch();
				return null;
			},
			closed: async (caller) => {
				if (claimed(caller) === undefined) return null;
				closed.add(caller.frame);
				settleFrame(caller.frame, "html-widgets: the frame closed");
				setValue(caller.widget, caller.frame, null);
				touch();
				return null;
			},
			run: ({ widget, frame, code, waitMs }, ctx) => {
				if (!listed(widget, frame)) {
					return Promise.resolve({
						ok: false,
						error: `html-widgets: no open frame ${frame} of this widget (frames lists the open ones)`,
					});
				}
				const id = uuidv7() as AskId;
				return new Promise<RunAnswer>((resolve) => {
					const timer = setTimeout(
						() => settle(id, { ok: false, error: "html-widgets: the frame did not answer in time" }),
						waitMs ?? RUN_WAIT_MS,
					);
					// A Stop of the call takes its ask back: the code doesn't run once nobody waits for it.
					const stopped = () => settle(id, { ok: false, error: "html-widgets: the run was stopped" });
					ctx.abortSignal?.addEventListener("abort", stopped, { once: true });
					waiting.set(id, {
						frame,
						settle: (answer) => {
							clearTimeout(timer);
							ctx.abortSignal?.removeEventListener("abort", stopped);
							resolve(answer);
						},
					});
					asks.set({ ...asks.value, [frame]: [...asksOf(asks.value, frame), { id, code }] });
					if (ctx.abortSignal?.aborted === true) stopped();
				});
			},
			answer: async ({ answer, ...caller }) => {
				// Only the hold of the frame that was asked settles its ask.
				if (claimed(caller) !== undefined && waiting.get(answer.id)?.frame === caller.frame) {
					settle(answer.id, answerOf(answer));
				}
				return null;
			},
		};
	});
	host.serve(
		WidgetFrame,
		({ widget, frame }, principal, _admitted, self) => {
			const hub = self.get(OpenFrames, {});
			// Admitted for people only (`reader`): the hold's person, as the hub's claims name them.
			const caller = { widget, frame, owner: callerKey(principal) };
			return {
				// The frame's asks reach the hold its claim names, and no other hold of the same id.
				asks: self.derive([hub.asks, hub.claims], ([by, claims]) => {
					const claim = Object.hasOwn(claims, frame) ? claims[frame] : undefined;
					// Cast: the rows are read-only here; Chord's state takes them as they are.
					return (
						claim?.widget === widget && claim.owner === caller.owner ? asksOf(by, frame) : NO_ASKS
					) as FrameAsk[];
				}),
				seen: (seen, ctx) => hub.seen({ ...caller, seen }, ctx),
				answer: (answer, ctx) => hub.answer({ ...caller, answer }, ctx),
				closed: (ctx) => hub.closed(caller, ctx),
				present: ({ json }, ctx) => hub.present({ ...caller, value: presentValue(json) }, ctx),
			};
		},
		{ admit: reader },
	);
}

/** A frame's live value as its JSON text says: the page's text, a trust boundary. */
function presentValue(json: string): JsonValue {
	try {
		return JSON.parse(json) as JsonValue;
	} catch {
		throw invalid("args", "html-widgets: a frame's live value is no JSON");
	}
}

/** Frame `frame`'s asks in `by`: own keys only, as a frame id is the view's text. */
function asksOf(by: AsksByFrame, frame: FrameId): readonly FrameAsk[] {
	return Object.hasOwn(by, frame) ? by[frame]! : NO_ASKS;
}

/** `by` without ask `id` of frame `frame`: the frame's key gone with its last ask. */
function withoutAsk(by: AsksByFrame, frame: FrameId, id: AskId): AsksByFrame {
	const left = asksOf(by, frame).filter((row) => row.id !== id);
	const { [frame]: _settled, ...rest } = by;
	return left.length === 0 ? rest : { ...rest, [frame]: left };
}

/**
 * Whether `held` is frame `frame`'s hold that `claim` names: that frame, its widget, its person (another frame of the
 * same person keeps no claim of a frame whose hold went).
 */
function heldBy(held: Presence<typeof WidgetFrame, PiRoamPrincipal>, frame: FrameId, claim: Claim): boolean {
	return (
		held.params.frame === frame &&
		held.params.widget === claim.widget &&
		held.principal?.kind === "person" &&
		callerKey(held.principal) === claim.owner
	);
}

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

/**
 * The listed frames by widget (`held`: one per hold; a person's whose frame reported under its claim and didn't close),
 * each widget's rows from `previous` while they are the same.
 */
function byWidget(
	held: readonly Presence<typeof WidgetFrame, PiRoamPrincipal>[],
	claims: ReadonlyMap<FrameId, Claim>,
	said: ReadonlyMap<FrameId, Said>,
	closed: ReadonlySet<FrameId>,
	previous: ByWidget,
): ByWidget {
	const grouped: ByWidget = {};
	for (const one of held) {
		const { params, principal } = one;
		const claim = claims.get(params.frame);
		const own = said.get(params.frame);
		if (principal?.kind !== "person" || own === undefined || closed.has(params.frame)) continue;
		if (claim === undefined || !heldBy(one, params.frame, claim)) continue;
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

/** Whether two rows say the same, the person who has the frame open included. */
function sameRow(a: FrameRow, b: FrameRow): boolean {
	return (
		a.frame === b.frame &&
		a.version === b.version &&
		a.name === b.name &&
		a.since === b.since &&
		a.by.kind === b.by.kind &&
		(a.by.kind !== "person" || b.by.kind !== "person" || a.by.person === b.by.person) &&
		sameSeen(a, b)
	);
}

const OPEN: Admission<Record<string, never>> = allow({});

const NO_READ: Admission<never> = deny("html-widgets: no access to this widget");

/**
 * `WidgetFrame`'s admission: a person who may read the widget where they see it (live: a thing of the widget kind they
 * are let in on with Read; Write gives it, and an answer's ticks hold the ticks they give); nobody else.
 */
const reader: Admit<typeof WidgetFrame, PiRoamPrincipal> = ({ workspace, widget }, principal, self) => {
	if (principal.kind !== "person") return constant(NO_READ);
	const { answers } = self.get(Gives, { workspace, callerKey: callerKey(principal) });
	// Own keys only: a widget id is no key of the object's prototype.
	return self.derive([answers], ([given]) => {
		const answer = Object.hasOwn(given, widget) ? given[widget] : undefined;
		return answer?.kind === WidgetKind.name && answer.ticks.includes("read") ? OPEN : NO_READ;
	});
};
