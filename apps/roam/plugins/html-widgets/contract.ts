// The widget kind (`pi.html-widgets.widget`, `@earendil-works/pi-roam/v1/html-widgets`): an HTML document the agents make for a
// person (a chart, a form, a small tool), run in a sandboxed frame, every version kept. Its state (`pi.state`: one JSON
// object per widget, across its versions) is kept on the server and shared live between everyone who has it open and
// the agents. Whoever may write a widget sees its open frames and runs code in one of them; a frame sends a value to the
// main agent of the session the widget lives in (`pi.send`), by the person who has it open. And the widget tools
// (`pi.html-widgets.tools`): which of the tools over widgets a place's agents get. Data only: every facet imports it.

import {
	arr,
	type Brand,
	bool,
	Caller,
	described,
	EpochMs,
	editor,
	type IdOf,
	int,
	type JsonValue,
	lit,
	map,
	method,
	nul,
	obj,
	oneOf,
	opt,
	participant,
	type Schema,
	Server,
	type Static,
	str,
	union,
	unknown,
	viewer,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { messages } from "./messages.ts";
import { htmlWidgetsPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations`).
export { messages } from "./messages.ts";

/**
 * The largest widget, in UTF-8 bytes (2 MiB): far above what a model writes in one go, room for data
 * written into the widget, and a stop for a runaway or a pasted file before it fills the store and the agent's context.
 * The store checks it on every version written (`write`, `edit`, a make's first version).
 */
export const WIDGET_BYTES_MAX = 2 * 1024 * 1024;

/**
 * A version's HTML: a whole document. The schema bounds its UTF-16 code units by `WIDGET_BYTES_MAX`, a loose bound (a
 * code unit is at least one UTF-8 byte) that refuses an oversized argument before it reaches the store, which checks
 * the bytes.
 */
export const WidgetHtml = str({ min: 1, max: WIDGET_BYTES_MAX });

/** A version's number: 1 for the first, one more for each written after it. */
export const WidgetVersion = int({ min: 1 });

/** An exact replacement in a widget's newest version: `old` occurs in it exactly once. */
export const WidgetEdit = obj({ old: str({ min: 1, max: WIDGET_BYTES_MAX }), new: str({ max: WIDGET_BYTES_MAX }) });

/** An exact replacement (see `WidgetEdit`). */
export type WidgetEdit = Static<typeof WidgetEdit>;

/** How many replacements one edit takes. */
export const EDITS_MAX = 100;

/** The replacements of one edit, applied in order: 1 to `EDITS_MAX`. */
export const WidgetEdits = arr(WidgetEdit, { min: 1, max: EDITS_MAX });

/** A version as lists show it: its number and when it was written. */
export const VersionRow = obj({ version: WidgetVersion, writtenAt: EpochMs });

/** A version as lists show it (see `VersionRow`). */
export type VersionRow = Static<typeof VersionRow>;

/** A version read whole: its number, when it was written, and its HTML. */
export const VersionRead = obj({ version: WidgetVersion, writtenAt: EpochMs, html: str() });

/** A version read whole (see `VersionRead`). */
export type VersionRead = Static<typeof VersionRead>;

/** The longest error text an open widget reports; past it the widget's text is cut. */
export const ERROR_MAX = 2_000;

/** How many errors a widget keeps for its newest version: the first ones it reported, each text once. */
export const ERRORS_MAX = 20;

/**
 * What kind of error an open widget hit: its console's `console.error` (`console`), an uncaught error or rejection
 * (`uncaught`), or a resource its CSP blocked (`blocked`).
 */
export const ErrorKind = oneOf("console", "uncaught", "blocked");

/** What kind of error an open widget hit (see `ErrorKind`). */
export type ErrorKind = Static<typeof ErrorKind>;

/** One error as a report carries it: its kind and its text, cut to `ERROR_MAX`. */
export const ErrorReport = obj({ kind: ErrorKind, text: str({ max: ERROR_MAX }) });

/** One error as a report carries it (see `ErrorReport`). */
export type ErrorReport = Static<typeof ErrorReport>;

/** What one report of an open widget carries: up to `ERRORS_MAX` errors. */
export const ErrorReports = arr(ErrorReport, { max: ERRORS_MAX });

/**
 * An error the newest version reported in an open widget: its kind and text, when it first came, and who reported it
 * first (`by`; a person's `name` as it was then, `""` for anyone else), and whether they could write the widget then
 * (`writes`): text anyone who may read a widget can send, so the agent reads who sent it.
 */
export const WidgetError = obj({
	kind: ErrorKind,
	text: str({ max: ERROR_MAX }),
	at: EpochMs,
	by: Caller,
	name: str(),
	writes: bool(),
});

/** An error a widget reported (see `WidgetError`). */
export type WidgetError = Static<typeof WidgetError>;

/** What a widget's newest version reported going wrong: the version, and its errors in the order they first came. */
export const WidgetErrors = obj({ version: WidgetVersion, errors: arr(WidgetError) });

/** What a widget's newest version reported going wrong (see `WidgetErrors`). */
export type WidgetErrors = Static<typeof WidgetErrors>;

/** One open frame of a widget: an id its view mints for each version it loads, never reused. */
export type FrameId = Brand<string, "pi.html-widgets.frame">;
export const FrameId = str<FrameId>({ min: 1, max: 64, pattern: "^[A-Za-z0-9_-]+$" });

/**
 * One open frame of a widget as `frames` lists it, from its first report on: its id, who has it open (a person's
 * `name` as signed in), the version it shows, its size in CSS pixels, whether it is in front (its tab and its pane),
 * and since when (its first report).
 */
export const FrameRow = obj({
	frame: described(FrameId, "The open frame: what run takes as `frame`."),
	by: described(Caller, "Who has it open."),
	name: described(str(), "Their name as signed in."),
	version: described(WidgetVersion, "The version the frame shows."),
	width: described(int({ min: 0 }), "The frame's width in CSS pixels."),
	height: described(int({ min: 0 }), "The frame's height in CSS pixels."),
	visible: described(bool(), "Whether it is in front now (its tab and its pane): one behind may not answer in time."),
	since: described(EpochMs, "Since when the frame is open (its first report)."),
});

/** One open frame of a widget (see `FrameRow`). */
export type FrameRow = Static<typeof FrameRow>;

/** The longest code `run` takes, in UTF-16 code units. */
export const RUN_CODE_MAX = 256 * 1024;

/** The longest answer a frame gives to `run`, as JSON text: a screenshot as a data URL fits. */
export const RUN_VALUE_MAX = 1024 * 1024;

/** How long `run` waits for a frame's answer when the caller names no time, and the longest it may name. */
export const RUN_WAIT_MS = 10_000;

/** The longest `run` may name to wait for a frame's answer. */
export const RUN_WAIT_MAX_MS = 60_000;

/** What `run` takes: the frame, the body of an async function to run in it, and how long to wait for its answer. */
export const RUN_FIELDS = {
	frame: described(FrameId, "The open frame to run it in: a row's `frame` from frames."),
	code: described(
		str({ min: 1, max: RUN_CODE_MAX }),
		"The body of an async function, run in the widget: `return` gives the answer's value (through JSON).",
	),
	waitMs: opt(
		described(
			int({ min: 100, max: RUN_WAIT_MAX_MS }),
			`How long to wait for the frame's answer, in milliseconds (default ${RUN_WAIT_MS}, at most ${RUN_WAIT_MAX_MS}).`,
		),
	),
};

/** What `run` takes (see `RUN_FIELDS`). */
export const RunArgs = obj(RUN_FIELDS);

/** What `run` answers: the value the code returned (as JSON gives it back), or what it threw. */
export const RunAnswer = union([
	obj({ ok: lit(true), value: described(unknown(), "What the code returned, through JSON.") }),
	obj({ ok: lit(false), error: described(str(), "What it threw, or why the frame didn't answer.") }),
]);

/** What `run` answers (see `RunAnswer`). */
export type RunAnswer = Static<typeof RunAnswer>;

/** An ask's id: the server's, one per `run`. */
export type AskId = Brand<string, "pi.html-widgets.ask">;
export const AskId = str<AskId>({ min: 1, max: 64 });

/** Code a frame is asked to run: the ask's id and the code. */
export const FrameAsk = obj({ id: AskId, code: str({ max: RUN_CODE_MAX }) });

/** Code a frame is asked to run (see `FrameAsk`). */
export type FrameAsk = Static<typeof FrameAsk>;

/** What a frame answers to an ask: what its code returned as JSON text (none: `undefined`), or what it threw. */
export const FrameAnswer = union([
	obj({ id: AskId, ok: lit(true), json: opt(str({ max: RUN_VALUE_MAX })) }),
	obj({ id: AskId, ok: lit(false), error: str({ max: ERROR_MAX }) }),
]);

/** What a frame answers to an ask (see `FrameAnswer`). */
export type FrameAnswer = Static<typeof FrameAnswer>;

/** A frame's size in CSS pixels and whether it is in front (its tab and its pane). */
export const FrameSeen = obj({ width: int({ min: 0 }), height: int({ min: 0 }), visible: bool() });

/** A frame's size and whether it is in front (see `FrameSeen`). */
export type FrameSeen = Static<typeof FrameSeen>;

/** The longest value `pi.send` sends, as JSON text. */
export const SEND_MAX = 64 * 1024;

/**
 * What a frame sends to the agent of the session the widget lives in (`pi.send`): the version it shows, the value as
 * JSON text, and an id the frame chose (a retried send with the same id is taken once).
 */
export const SendArgs = obj({
	version: WidgetVersion,
	json: str({ min: 1, max: SEND_MAX }),
	requestId: str({ min: 1, max: 200 }),
});

/**
 * What a widget's frame sent (`pi.send`), as the transcript draws it: the widget, its name then and the version the
 * frame showed, and the value as JSON text. Placed as an input by the person who sent it (the harness keeps the author
 * beside it); the main agent reads it as their message. A changed shape is a new entry kind.
 */
export type WidgetSendData = {
	readonly widget: WidgetId;
	readonly name: string;
	readonly version: number;
	readonly json: string;
};

/** A widget's send in a session's transcript (see `WidgetSendData`). */
export const WidgetSend = htmlWidgetsPlugin.entry<WidgetSendData>("send");

/**
 * The largest state a widget keeps, as UTF-8 JSON (1 MiB): room for what a small tool collects (a checklist, a form's
 * answers, a board of a few hundred cards), a stop for a runaway loop before it fills the store and every viewer's
 * link. The store checks it on every change.
 */
export const STATE_BYTES_MAX = 1024 * 1024;

/** The most ops one change carries: Chord Delta's own cap on one transaction's ops. */
export const STATE_OPS_MAX = 4_096;

/**
 * A widget's state: one JSON object, `{}` until first changed. Cast: a JSON value's schema takes any value, and what
 * reaches it is JSON only (the wire and Delta's ops carry nothing else).
 */
export const WidgetStateValue = map(unknown() as Schema<JsonValue>);

/**
 * A widget's state and its revision: one more for each change, so a frame knows which of its own changes the value
 * already holds (`pi.state`'s confirmed changes).
 */
export const WidgetState = obj({ value: WidgetStateValue, revision: int({ min: 0 }) });

/** A widget's state and its revision (see `WidgetState`). */
export type WidgetState = Static<typeof WidgetState>;

/**
 * One change of a widget's state: Chord Delta's ops (`["s", path, value]` sets, `["d", path]` deletes, `["p", path,
 * at, remove, items]` splices an array, …), paths relative to the state's value. Checked by the store (Delta's
 * validator: the verbs, their shapes, no `__proto__` or `constructor` in a path).
 */
export const StateOps = arr(unknown(), { min: 1, max: STATE_OPS_MAX });

/** The longest live value one open frame shows the others (`pi.presence.set`), as JSON text. */
export const PRESENCE_MAX = 4 * 1024;

/**
 * One open frame of a widget as the people using it see it (`pi.presence`): its id, who has it open (a person's `name`
 * as signed in), the version it shows, since when it is listed, whether it is in front (its tab and its pane: a kept
 * pane behind another is open, not in front), and the live value it set last (`null`: none). Live only: nothing of it
 * is saved.
 */
export const PresentRow = obj({
	frame: FrameId,
	by: Caller,
	name: str(),
	version: WidgetVersion,
	since: EpochMs,
	visible: bool(),
	// Cast: what reaches it is JSON only (the hub parses each frame's text as JSON), which `unknown()` doesn't say.
	value: unknown() as Schema<JsonValue>,
});

/** One open frame of a widget as the people using it see it (see `PresentRow`). */
export type PresentRow = Static<typeof PresentRow>;

/**
 * The widget kind's one view (`pi.html-widgets.widget`): the token other plugins name it by ("Opens with",
 * `Recommended`).
 */
export const WidgetView = htmlWidgetsPlugin.view("widget");

/** Methods for a widget's versions and shared state, independent of its open frames. */
export const WIDGET_CONTENT_METHODS = {
	/** Version `version` whole (the newest when left out); refused for a version the widget doesn't have. */
	readVersion: method(obj({ version: opt(WidgetVersion) }), VersionRead),
	/** Writes the next version whole; answers its number. */
	writeVersion: method(obj({ html: WidgetHtml }), WidgetVersion),
	/**
	 * Writes the next version as the newest with `edits` applied in order, each `old` occurring exactly once in the
	 * text it applies to; answers its number. Refused, writing nothing, when one doesn't apply.
	 */
	edit: method(obj({ edits: WidgetEdits }), WidgetVersion),
	/**
	 * Applies `ops` to the widget's state in one step (all or none); answers the revision that holds them. Refused for
	 * an op Delta's validator refuses and for a state past `STATE_BYTES_MAX`.
	 */
	changeState: method(obj({ ops: StateOps }), obj({ revision: int({ min: 1 }) })),
} as const;

/**
 * A widget: Read sees its newest version and its errors, frames any version (`frame`: a one-time address of the widget
 * route, sandboxed), reports what an open widget hit and sends a value to the agent of the session it lives in
 * (`send`), reads and changes its state (`widgetState`, `changeState`: whoever opens a widget uses it) and sees who
 * else has it open with their live values (`present`); Source, agents' only, reads a version's HTML (`readVersion`);
 * Write includes Read, writes the next version, sees the open frames (`frames`) and runs code in one (`run`: whoever
 * may write a widget runs code in every frame of it anyway). People get a widget's HTML only as the sandboxed frame
 * runs it: HTML the Pi's page put into itself would run on the Pi's origin, with the person's sign-in, which is what
 * the sandbox keeps a widget from.
 */
export const WidgetKind = htmlWidgetsPlugin.thing("widget", {
	version: 1,
	make: { atLeast: editor },
	state: {
		/** The newest version (its number, when it was written); live for every reader, watched or not. */
		newest: VersionRow,
		/** What the newest version reported going wrong in open widgets; empty once a newer version is written. */
		errors: WidgetErrors,
		/** The widget's open frames, each from its first report until it closes. */
		frames: arr(FrameRow),
		/** The widget's state and its revision, live: `{}` at 0 until first changed (`state` is a reference's own). */
		widgetState: WidgetState,
		/** Who has the widget open now, each open frame with the live value it set last (`pi.presence`). */
		present: arr(PresentRow),
	},
	methods: {
		readVersion: WIDGET_CONTENT_METHODS.readVersion,
		/**
		 * A one-time address of the widget route showing version `version` (the newest when left out) in a sandboxed
		 * frame, for the calling person's sign-in; refused for a version the widget doesn't have and for a caller with no
		 * sign-in (an agent).
		 */
		frame: method(obj({ version: opt(WidgetVersion) }), obj({ version: WidgetVersion, url: str() })),
		/**
		 * What an open widget of version `version` hit (each text cut to `ERROR_MAX`): kept while it is the newest,
		 * each text once, the first `ERRORS_MAX`, with who reported it; dropped for an older version.
		 */
		report: method(obj({ version: WidgetVersion, errors: ErrorReports })),
		/** Delivers a frame's value to the main agent of the session the widget lives in, by the calling person. */
		send: method(SendArgs, nul()),
		changeState: WIDGET_CONTENT_METHODS.changeState,
		writeVersion: WIDGET_CONTENT_METHODS.writeVersion,
		edit: WIDGET_CONTENT_METHODS.edit,
		/** Runs code in open frame `frame`; answers what it returned or threw, or that it didn't answer in time. */
		run: method(RunArgs, RunAnswer),
	},
	ticks: {
		// Reporting, sending and the state come with reading: whoever opens a widget runs it, so whoever opens it says
		// what it hit (bounded per version by `ERRORS_MAX`), sends what it collects and changes its state.
		read: {
			label: messages.message("tickRead"),
			gives: ["newest", "errors", "frame", "report", "send", "widgetState", "changeState", "present"],
			atLeast: viewer,
		},
		// The HTML as text, for agents only (their read tool, a mention): a person's widget has it only through the frame.
		source: { label: messages.message("tickSource"), for: "agents", gives: ["readVersion"], atLeast: viewer },
		// An editing tick gives the reading one (target §3): nobody writes a widget they can't see.
		write: {
			label: messages.message("tickWrite"),
			gives: ["read", "writeVersion", "edit", "frames", "run"],
			atLeast: participant,
		},
	},
	/** The first version. */
	input: obj({ html: WidgetHtml }),
});

/** A widget's id: a thing of `WidgetKind`. */
export type WidgetId = IdOf<typeof WidgetKind>;

/** A widget's id as a schema (see `WidgetId`). */
export const WidgetId = str<WidgetId>();

/**
 * One open frame of a widget, on the server: each frame its view loads holds one, with an id of its own, while it is
 * open, and that hold is what `frames` lists (Chord's presence: a closed tab or a dropped link takes it out, and the
 * frame says `closed` as it unmounts, before its hold's linger ends). It carries the code `run` asks it to run (`asks`)
 * and takes the frame's size (`seen`), its answers (`answer`), its live value for the others (`present`) and its end
 * (`closed`). Admitted for a person who may read the widget.
 */
export const WidgetFrame = htmlWidgetsPlugin.remote("frame", {
	version: 1,
	params: { workspace: WorkspaceId, widget: WidgetId, version: WidgetVersion, frame: FrameId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { asks: arr(FrameAsk) },
	methods: {
		seen: method(FrameSeen),
		answer: method(FrameAnswer),
		closed: method(),
		/** The frame's live value for the others (`pi.presence.set`), as JSON text: `null` clears it. */
		present: method(obj({ json: str({ min: 1, max: PRESENCE_MAX }) })),
	},
});

/** The widget tools' switches, in the order Settings shows them: each the last part of its tool's name. */
export const WIDGET_SWITCHES = [
	"read",
	"write",
	"edit",
	"state",
	"change_state",
	"errors",
	"frames",
	"run",
	"make",
] as const;

/**
 * The widget tools (`pi.html-widgets.tools`): one switch per tool, seeded in Pi with every tool on; Use gives the agents those
 * switched on (`toolSwitches`). What the agents may do with a widget stays the widget's: its Read, Source and Write.
 */
export const WidgetToolsKind = htmlWidgetsPlugin.thing("tools", toolSwitches(WIDGET_SWITCHES, "Widget tools"));

/** A widget tools thing's id. */
export type WidgetToolsId = IdOf<typeof WidgetToolsKind>;
