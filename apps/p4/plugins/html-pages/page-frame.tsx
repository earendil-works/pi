// A version of a page in its sandboxed frame, as the view (and the transcript's cards) draw it: the frame loads the
// page route's one-time address (`frame`, asked again for each version shown; a refused address is its words in the
// frame's place, never another version's frame), and the bridge's messages from that frame alone (`own.ts`,
// `BridgeMessage`: untrusted, each field checked) say what the page hit, reported to the page (`report`, each text once
// per frame, in batches, with its kind), and how tall its content is (for a card sized to its page).

import { reportError } from "@earendil-works/p4/v1";
import { type Access, ErrorLine, useAction, useMessages } from "@earendil-works/p4/v1/web";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { type HtmlPagesKind, PAGE_ERROR_MAX, PAGE_ERRORS_MAX, type PageReport } from "./contract.ts";
import { messages } from "./messages.ts";
import { BRIDGE_CHANNEL } from "./own.ts";
import styles from "./pages.module.css";

/** What a framed page gets: the page's Read, the version to show, and where its height goes. */
export type PageFrameProps = {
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
export function PageFrame({ read, version, onHeight, className }: PageFrameProps) {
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
): { kind: "error"; report: PageReport } | { kind: "size"; height: number } | undefined {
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
	return undefined;
}
