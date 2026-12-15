// A version of a page in its sandboxed frame, as the page view draws it.
// The one-time address is asked again for each version shown; a refused one shows its words, never another version's
// frame. The bridge's messages are taken from that frame alone and are untrusted: each field is checked. Each reported
// text goes once per frame, in batches.
//
// Each loaded frame holds a `PageViewer` of its own while it is open (a new viewer id per load): that hold is what the
// agents' `viewers` lists. The frame's size and whether its tab is in front go to it; the code it is asked to run goes
// into the frame once the bridge listens, and the bridge's answers go back. A value the page sends (`pi.send`) goes
// to the page's `send`, and the bridge is told whether it was delivered.

import type { WorkspaceId } from "@earendil-works/p4/v1";
import { reportError } from "@earendil-works/p4/v1";
import { type Access, ErrorLine, useAction, useHeld, useMessages } from "@earendil-works/p4/v1/web";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import {
	type HtmlPagesKind,
	PAGE_ERROR_MAX,
	PAGE_ERRORS_MAX,
	type PageId,
	type PageReport,
	PageViewer,
	RUN_VALUE_MAX,
	SEND_MAX,
} from "./contract.ts";
import { messages } from "./messages.ts";
import { BRIDGE_CHANNEL, type ViewMessage } from "./own.ts";
import styles from "./pages.module.css";

/** What a framed page gets: the page's Read, the version to show, and where its height goes. */
export type PageFrameProps = {
	readonly workspace: WorkspaceId;
	readonly page: PageId;
	readonly read: Access<typeof HtmlPagesKind.contract, "read">;
	readonly version: number;
	/** The content's height in CSS pixels, each time it changes (a card sizes itself by it). */
	readonly onHeight?: (height: number) => void;
	readonly className?: string;
};

/** How long a frame gathers errors before it reports them: a page failing in a loop sends one call a second. */
const REPORT_MS = 1_000;

/** One ask of a version's address: a new object for each read and version shown, so a return to a version asks anew. */
type Request = { readonly read: PageFrameProps["read"]; readonly version: number };

/** What a frame's address answered, for the request it was asked by: the address, or why there is none. */
type Loaded = {
	readonly request: Request;
	readonly answer:
		| { readonly kind: "url"; readonly url: string }
		| { readonly kind: "failed"; readonly error: string };
};

/**
 * Version `version` of a page in its sandboxed frame: nothing while its address is asked, its words where the address
 * was refused (never another version's frame under this version's label).
 */
export function PageFrame({ workspace, page, read, version, onHeight, className }: PageFrameProps) {
	const { t } = useMessages(messages);
	const frame = useRef<HTMLIFrameElement>(null);
	const [loaded, setLoaded] = useState<Loaded>();
	// Of the page: held while an address or a report is out. A new version's address is asked at once, the one before
	// dropped, and each report goes (`overlap`).
	const action = useAction(read);
	const run = useEffectEvent(action.overlap);
	// A version's one-time address, asked again whenever the version shown changes, also back to one shown before (its
	// address was used). `read` is one snapshot per grant.
	const request = useMemo((): Request => ({ read, version }), [read, version]);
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
	// This load's own viewer: a new id for each address loaded.
	const viewer = useMemo(() => (url === undefined ? undefined : newViewerId()), [url]);
	const viewerHold = useHeld(
		PageViewer,
		viewer === undefined ? undefined : { workspace, page, version, viewer },
		VIEWER_READ,
	);
	const viewerHeld = viewerHold.kind === "ready" ? viewerHold.held : undefined;
	const viewerAction = useAction(viewerHeld);
	const viewerRun = useEffectEvent(viewerAction.overlap);
	// Whether the bridge of the frame loaded now listens: asks wait for it.
	const [listening, setListening] = useState<string>();
	const post = (message: ViewMessage) => frame.current?.contentWindow?.postMessage(message, "*");
	// The asks posted into the frame loaded now, each once.
	const posted = useRef<{ url: string | undefined; ids: Set<string> }>({ url: undefined, ids: new Set() });
	useEffect(() => {
		if (viewerHeld === undefined || listening !== url) return;
		if (posted.current.url !== url) posted.current = { url, ids: new Set() };
		const { ids } = posted.current;
		for (const { id, code } of viewerHeld.data.asks) {
			if (ids.has(id)) continue;
			ids.add(id);
			post({ channel: BRIDGE_CHANNEL, kind: "run", id, code });
		}
	});
	// The frame's size and whether its tab is in front, told to its viewer whenever either changes.
	const tell = useEffectEvent(() => {
		const element = frame.current;
		if (viewerHeld === undefined || element === null) return;
		const seen = {
			width: Math.round(element.clientWidth),
			height: Math.round(element.clientHeight),
			// In front: its tab, and its pane (a kept pane hidden behind another is no frame anyone sees).
			visible: document.visibilityState === "visible" && element.checkVisibility(),
		};
		void viewerRun((ctx) => viewerHeld.plain.seen(seen, ctx));
	});
	useEffect(() => {
		const element = frame.current;
		if (viewerHeld === undefined || element === null) return;
		tell();
		const observer = new ResizeObserver(() => tell());
		observer.observe(element);
		const visibility = () => tell();
		document.addEventListener("visibilitychange", visibility);
		return () => {
			observer.disconnect();
			document.removeEventListener("visibilitychange", visibility);
		};
	}, [viewerHeld]);
	// An answer to an ask goes to the viewer; a send to the page, and back to the bridge whether it was delivered.
	const answered = useEffectEvent((answer: { id: string; ok: boolean; json?: string; error?: string }) => {
		if (viewerHeld === undefined) return;
		void viewerRun((ctx) => viewerHeld.plain.answer(answer, ctx)).then((done) => {
			if (done.kind === "failed") reportError("html-pages: an answer to run was not delivered", done.error);
		});
	});
	const deliver = useEffectEvent((id: string, json: string) => {
		void run((ctx) => read.send({ version, json, requestId: id }, ctx)).then((done) => {
			post(
				done.kind === "done"
					? { channel: BRIDGE_CHANNEL, kind: "sent", id, ok: true }
					: { channel: BRIDGE_CHANNEL, kind: "sent", id, ok: false, error: done.error },
			);
		});
	});
	// The bridge: messages from this frame's window only, reported for the version it loaded.
	useEffect(() => {
		if (url === undefined) return;
		const sent = new Set<string>();
		let queued: PageReport[] = [];
		let timer: ReturnType<typeof setTimeout> | undefined;
		const flush = () => {
			timer = undefined;
			const errors = queued.slice(0, PAGE_ERRORS_MAX);
			queued = [];
			void run((ctx) => read.report({ version, errors }, ctx)).then((reported) => {
				if (reported.kind === "failed")
					reportError("html-pages: a page's errors were not reported", reported.error);
			});
		};
		const heard = (event: MessageEvent) => {
			if (event.source === null || event.source !== frame.current?.contentWindow) return;
			const message = bridgeMessage(event.data);
			if (message === undefined) return;
			if (message.kind === "size") {
				onHeight?.(message.height);
				return;
			}
			if (message.kind === "ready") {
				setListening(url);
				return;
			}
			if (message.kind === "answer") {
				answered(message.answer);
				return;
			}
			if (message.kind === "send") {
				deliver(message.id, message.json);
				return;
			}
			if (sent.has(message.report.text) || sent.size >= PAGE_ERRORS_MAX) return;
			sent.add(message.report.text);
			queued.push(message.report);
			timer ??= setTimeout(flush, REPORT_MS);
		};
		window.addEventListener("message", heard);
		return () => {
			window.removeEventListener("message", heard);
			if (timer !== undefined) clearTimeout(timer);
		};
	}, [read, version, url, onHeight]);
	if (answer === undefined) return <div className={`${styles.frame} ${className ?? ""}`} data-html-pages-loading="" />;
	if (answer.kind === "failed") return <ErrorLine text={answer.error} />;
	return (
		<iframe
			className={`${styles.frame} ${className ?? ""}`}
			data-html-pages-frame={version}
			key={answer.url}
			ref={frame}
			referrerPolicy="no-referrer"
			// The route's CSP sandboxes it too; the attribute keeps it sandboxed should a proxy drop the header.
			sandbox="allow-scripts allow-modals"
			src={answer.url}
			title={t("frameTitle")}
		/>
	);
}

/** A message from a framed page as the bridge sends it, or `undefined` for anything else (a trust boundary). */
function bridgeMessage(
	data: unknown,
):
	| { kind: "error"; report: PageReport }
	| { kind: "size"; height: number }
	| { kind: "ready" }
	| { kind: "answer"; answer: { id: string; ok: boolean; json?: string; error?: string } }
	| { kind: "send"; id: string; json: string }
	| undefined {
	if (typeof data !== "object" || data === null) return undefined;
	const message = data as Record<string, unknown>;
	if (message.channel !== BRIDGE_CHANNEL) return undefined;
	if (message.kind === "error" && typeof message.text === "string" && message.text !== "") {
		const kind = message.source === "console" || message.source === "blocked" ? message.source : "uncaught";
		return { kind: "error", report: { kind, text: message.text.slice(0, PAGE_ERROR_MAX) } };
	}
	if (message.kind === "size" && typeof message.height === "number" && Number.isFinite(message.height)) {
		return { kind: "size", height: Math.max(0, message.height) };
	}
	if (message.kind === "ready") return { kind: "ready" };
	if (message.kind === "answer" && isId(message.id) && typeof message.ok === "boolean") {
		if (!message.ok) {
			const error = typeof message.error === "string" ? message.error.slice(0, PAGE_ERROR_MAX) : "";
			return { kind: "answer", answer: { id: message.id, ok: false, error } };
		}
		if (message.json === undefined) return { kind: "answer", answer: { id: message.id, ok: true } };
		if (typeof message.json !== "string") return undefined;
		if (message.json.length > RUN_VALUE_MAX) {
			const error = `The value is ${message.json.length} characters of JSON; at most ${RUN_VALUE_MAX}`;
			return { kind: "answer", answer: { id: message.id, ok: false, error } };
		}
		return { kind: "answer", answer: { id: message.id, ok: true, json: message.json } };
	}
	if (message.kind === "send" && isId(message.id) && typeof message.json === "string" && message.json !== "") {
		if (message.json.length > SEND_MAX) return undefined;
		return { kind: "send", id: message.id, json: message.json };
	}
	return undefined;
}

/** What a frame's viewer hold reads: the asks waiting in it. */
const VIEWER_READ = ["asks"] as const;

/** Whether `value` is an id as the bridge and the server make them: a short string. */
function isId(value: unknown): value is string {
	return typeof value === "string" && value !== "" && value.length <= 200;
}

/** A new viewer id: random, URL-safe. */
function newViewerId(): string {
	const bytes = crypto.getRandomValues(new Uint8Array(16));
	return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}
