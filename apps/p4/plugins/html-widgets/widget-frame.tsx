// A version of a widget in its sandboxed frame, as the widget view draws it.
// The one-time address is asked again for each version shown, and again when the frame loads a second time (its pane
// moved, which reloads an iframe, or the widget reloaded itself): an address is good for one load. A refused one shows
// its words, never another version's frame. The bridge's messages are taken from that frame alone and are untrusted (`bridge-message.ts`). Each reported
// text goes once per frame, in batches. The frame loaded now is linked to the server while it is open (`open-frame.ts`);
// a value the widget sends (`pi.send`) goes to the widget's `send`, and the bridge is told whether it was delivered.
// The widget's state (`pi.state`) goes into the frame once its bridge listens and again at each change (Chord's deltas
// on the hold, the value whole across the frame's boundary); a change the frame makes goes to the widget's
// `changeState`, and the bridge is told the revision that holds it, or why it was refused. Chord sends the state that
// holds a change before the change's answer, and a frame shown a value holding a change it still has on top would show
// it twice (an append, a splice): while one of the frame's changes is out, the values wait, and once its answer came the
// frame hears `changed` first, then the latest value.

import type { WorkspaceId } from "@earendil-works/p4/v1";
import { reportError } from "@earendil-works/p4/v1";
import { type Access, ErrorLine, useAction, useMessages } from "@earendil-works/p4/v1/web";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { bridgeMessage, withinSend } from "./bridge-message.ts";
import {
	ERRORS_MAX,
	type ErrorReport,
	type PresentRow,
	type WidgetId,
	type WidgetKind,
	type WidgetState,
} from "./contract.ts";
import { messages } from "./messages.ts";
import { useOpenFrame } from "./open-frame.ts";
import { BRIDGE_CHANNEL, type PresentPerson, type ViewMessage } from "./own.ts";
import { STATE_SCRIPT } from "./state-bridge.generated.ts";
import styles from "./widgets.module.css";

/** What a framed widget gets: where it is seen from, the widget, its Read, its state, and the version to show. */
export type FramedWidgetProps = {
	readonly workspace: WorkspaceId;
	readonly widget: WidgetId;
	readonly read: Access<typeof WidgetKind.contract, "read">;
	readonly state: WidgetState;
	readonly present: readonly PresentRow[];
	readonly version: number;
	readonly className?: string;
};

/** How long a frame gathers errors before it reports them: a widget failing in a loop sends one call a second. */
const REPORT_MS = 1_000;

/**
 * One ask of a version's address: a new object for each read, version shown and reload, so a return to a version, or a
 * frame loaded again, asks anew.
 */
type Request = { readonly read: FramedWidgetProps["read"]; readonly version: number; readonly reload: number };

/** What a frame's address answered, for the request it was asked by: the address, or why there is none. */
type Loaded = {
	readonly request: Request;
	readonly answer:
		| { readonly kind: "url"; readonly url: string }
		| { readonly kind: "failed"; readonly error: string };
};

/**
 * Version `version` of a widget in its sandboxed frame: nothing while its address is asked, its words where the address
 * was refused (never another version's frame under this version's label).
 */
export function FramedWidget({ workspace, widget, read, state, present, version, className }: FramedWidgetProps) {
	const { t } = useMessages(messages);
	const frame = useRef<HTMLIFrameElement>(null);
	const [loaded, setLoaded] = useState<Loaded>();
	// Of the widget: held while an address or a report is out. A new version's address is asked at once, the one before
	// dropped, and each report goes (`overlap`).
	const action = useAction(read);
	const run = useEffectEvent(action.overlap);
	// A version's one-time address, asked again whenever the version shown changes, also back to one shown before (its
	// address was used). `read` is one snapshot per grant.
	// Bumped when the frame loads its address a second time: the address was used by its first load.
	const [reload, setReload] = useState(0);
	const request = useMemo((): Request => ({ read, version, reload }), [read, version, reload]);
	useEffect(() => {
		let current = true;
		void run((ctx) => request.read.frame({ version: request.version }, ctx)).then((answer) => {
			if (!current) return;
			setLoaded({ request, answer: answer.kind === "done" ? { kind: "url", url: answer.value.url } : answer });
		});
		return () => {
			current = false;
		};
	}, [request]);
	// The answer to the request asked now; an earlier request's, also for this same version, stays undrawn.
	const answer = loaded?.request === request ? loaded.answer : undefined;
	const url = answer?.kind === "url" ? answer.url : undefined;
	// Whether the bridge of the frame loaded now listens: asks wait for it.
	const [listening, setListening] = useState<string>();
	const opened = useOpenFrame({
		workspace,
		widget,
		version,
		url,
		element: frame,
		listening: url !== undefined && listening === url,
	});
	const { answered } = opened;
	// A send goes to the widget; the bridge that sent it hears whether it was delivered, and no other: a frame loaded
	// since (another version, a reload) gets no reply to a send it never made.
	const deliver = useEffectEvent((id: string, json: string, from: MessageEventSource) => {
		const reply = (message: ViewMessage) => {
			if (frame.current?.contentWindow === from) frame.current.contentWindow.postMessage(message, "*");
		};
		if (!withinSend(json)) {
			reply({ channel: BRIDGE_CHANNEL, kind: "sent", id, ok: false, error: "html-widgets: the value is too long" });
			return;
		}
		void run((ctx) => read.send({ version, json, requestId: id }, ctx)).then((done) => {
			reply(
				done.kind === "done"
					? { channel: BRIDGE_CHANNEL, kind: "sent", id, ok: true }
					: { channel: BRIDGE_CHANNEL, kind: "sent", id, ok: false, error: done.error },
			);
		});
	});
	// `pi.state`'s module into the frame whose bridge listens, once (it came with this plugin's bundle, cached), then the
	// state: once it listens, and at every change.
	const ready = url !== undefined && listening === url;
	useEffect(() => {
		if (!ready) return;
		const module: ViewMessage = { channel: BRIDGE_CHANNEL, kind: "state-module", code: STATE_SCRIPT };
		frame.current?.contentWindow?.postMessage(module, "*");
	}, [ready]);
	// The frame's changes out now, and whether a value came meanwhile (held until their answers came).
	const flight = useRef({ changes: 0, held: false, latest: state });
	const postState = useEffectEvent((value: WidgetState) => {
		const message: ViewMessage = { channel: BRIDGE_CHANNEL, kind: "state", ...value };
		frame.current?.contentWindow?.postMessage(message, "*");
	});
	useEffect(() => {
		if (!ready) return;
		flight.current.latest = state;
		if (flight.current.changes > 0) flight.current.held = true;
		else postState(state);
	}, [ready, state]);
	// Who has it open, this frame marked, into the frame whose bridge listens: once it does, and at every change.
	const own = opened.frame;
	useEffect(() => {
		if (!ready) return;
		const people = present.map(
			({ frame: id, by, name, since, visible, value }): PresentPerson => ({
				frame: id,
				name,
				person: by.kind === "person" ? by.person : undefined,
				me: id === own,
				since,
				visible,
				value,
			}),
		);
		const message: ViewMessage = { channel: BRIDGE_CHANNEL, kind: "presence", people };
		frame.current?.contentWindow?.postMessage(message, "*");
	}, [ready, present, own]);
	const presentValue = useEffectEvent((json: string) => opened.present(json));
	// A change of the frame's goes to the widget; the bridge that made it hears the revision that holds it, or why not,
	// then the latest value if one waited for the answer.
	const change = useEffectEvent((id: string, ops: readonly unknown[], from: MessageEventSource) => {
		const reply = (message: ViewMessage) => {
			if (frame.current?.contentWindow === from) frame.current.contentWindow.postMessage(message, "*");
		};
		flight.current.changes += 1;
		void run((ctx) => read.changeState({ ops: [...ops] }, ctx)).then((done) => {
			reply(
				done.kind === "done"
					? { channel: BRIDGE_CHANNEL, kind: "changed", id, ok: true, revision: done.value.revision }
					: { channel: BRIDGE_CHANNEL, kind: "changed", id, ok: false, error: done.error },
			);
			flight.current.changes -= 1;
			if (flight.current.changes > 0 || !flight.current.held) return;
			flight.current.held = false;
			postState(flight.current.latest);
		});
	});
	// The bridge: messages from this frame's window only, reported for the version it loaded.
	useEffect(() => {
		if (url === undefined) return;
		const sent = new Set<string>();
		let queued: ErrorReport[] = [];
		let timer: ReturnType<typeof setTimeout> | undefined;
		const flush = () => {
			timer = undefined;
			const errors = queued.slice(0, ERRORS_MAX);
			queued = [];
			void run((ctx) => read.report({ version, errors }, ctx)).then((reported) => {
				if (reported.kind === "failed")
					reportError("html-widgets: a widget's errors were not reported", reported.error);
			});
		};
		const heard = (event: MessageEvent) => {
			if (event.source === null || event.source !== frame.current?.contentWindow) return;
			const message = bridgeMessage(event.data);
			switch (message?.kind) {
				case undefined:
					return;
				case "ready":
					setListening(url);
					return;
				case "answer":
					answered(message.answer);
					return;
				case "send":
					deliver(message.id, message.json, event.source);
					return;
				case "change":
					change(message.id, message.ops, event.source);
					return;
				case "presence-set":
					presentValue(message.json);
					return;
				case "error":
					if (sent.has(message.report.text) || sent.size >= ERRORS_MAX) return;
					sent.add(message.report.text);
					queued.push(message.report);
					timer ??= setTimeout(flush, REPORT_MS);
			}
		};
		window.addEventListener("message", heard);
		return () => {
			window.removeEventListener("message", heard);
			// What the frame hit before it went (another version, its view gone) is still the widget's.
			if (timer !== undefined) {
				clearTimeout(timer);
				flush();
			}
		};
	}, [read, version, url, answered]);
	// Its loads: the first is the address's; a second (a moved pane, the widget reloading itself) finds the address
	// used, so a new one is asked.
	const loads = useRef(0);
	useEffect(() => {
		if (url !== undefined) loads.current = 0;
	}, [url]);
	const framed = () => {
		loads.current += 1;
		if (loads.current > 1) setReload((n) => n + 1);
	};
	if (answer === undefined)
		return <div className={`${styles.frame} ${className ?? ""}`} data-html-widgets-loading="" />;
	if (answer.kind === "failed") return <ErrorLine text={answer.error} />;
	return (
		<iframe
			className={`${styles.frame} ${className ?? ""}`}
			data-html-widgets-frame={version}
			key={answer.url}
			onLoad={framed}
			ref={frame}
			referrerPolicy="no-referrer"
			// The route's CSP sandboxes it too; the attribute keeps it sandboxed should a proxy drop the header.
			sandbox="allow-scripts allow-modals"
			src={answer.url}
			title={t("frameTitle")}
		/>
	);
}
