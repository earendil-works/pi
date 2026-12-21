// A loaded frame's link to the server (`WidgetFrame`): its hold, with an id of its own per address loaded, is what the
// agents' `frames` lists. It reports the frame's size and whether it is in front, each time either changes, and again
// when the page's connection comes back (the server may have forgotten it meanwhile); posts the code it is asked to run
// into the frame once the bridge listens, each ask once; passes the bridge's answers back; and says `closed` as the
// frame goes, so it leaves the list before its hold's linger ends. The frame's live value (`pi.presence.set`) counts
// only once a report claimed the frame: the last one set is kept for that frame, sent as soon as a report of the link
// succeeded, and again after each report anew (the connection back, a new link), so one set early or while the link
// was down is not lost; a frame loaded since (another version, a reload) starts with none.

import { reportError, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { PageConnection, useAction, useHeld, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { type RefObject, useCallback, useEffect, useEffectEvent, useMemo, useRef } from "react";
import { type FrameAnswer, type FrameId, type FrameSeen, WidgetFrame, type WidgetId } from "./contract.ts";
import { BRIDGE_CHANNEL, sameSeen, type ViewMessage } from "./own.ts";

/** What a frame's hold reads: the asks waiting in it. */
const FRAME_READ = ["asks"] as const;

/**
 * The frame loaded now: where it is seen from, the widget, the version, its address, its element and whether it
 * listens.
 */
export type OpenFrame = {
	readonly workspace: WorkspaceId;
	readonly widget: WidgetId;
	readonly version: number;
	/** Its address; `undefined` while none is loaded. */
	readonly url: string | undefined;
	readonly element: RefObject<HTMLIFrameElement | null>;
	/** Whether its bridge listens (said `ready`): asks wait for it. */
	readonly listening: boolean;
};

/**
 * What the frame loaded now gives its view: its id (`undefined` while none is loaded), what passes an answer of its
 * bridge on, and what passes its live value for the others on (`pi.presence.set`). Both one function for as long as the
 * frame's link.
 */
export type OpenedFrame = {
	readonly frame: FrameId | undefined;
	readonly answered: (answer: FrameAnswer) => void;
	readonly present: (json: string) => void;
};

/** Holds the frame loaded now (see the file's head). */
export function useOpenFrame(open: OpenFrame): OpenedFrame {
	const { workspace, widget, version, url, element, listening } = open;
	// This load's own id: a new one for each address loaded.
	const frame = useMemo(() => (url === undefined ? undefined : newFrameId()), [url]);
	const hold = useHeld(
		WidgetFrame,
		frame === undefined ? undefined : { workspace, widget, version, frame },
		FRAME_READ,
	);
	const held = hold.kind === "ready" ? hold.held : undefined;
	// The calls of the frame's link; `plain` is one snapshot per grant, kept while the asks change.
	const plain = held?.plain;
	const action = useAction(plain);
	const call = useEffectEvent(action.overlap);
	usePostedAsks(held?.data.asks, listening ? element : undefined);
	// Its size and whether it is in front, told when either changes; its end, told as it goes.
	const told = useRef<FrameSeen>(undefined);
	// The last live value set, by the frame it was set in (a frame loaded since, another version, starts with none), and
	// the claims of the frame: bumped as reports start anew; `claimed` is the one a report succeeded in, so the value goes
	// once per claim.
	const value = useRef<{ readonly frame: FrameId; readonly json: string } | undefined>(undefined);
	const claims = useRef({ now: 0, claimed: -1 });
	const sendValue = useEffectEvent(() => {
		if (plain === undefined || value.current === undefined || value.current.frame !== frame) return;
		const { json } = value.current;
		// A lost live value is no error: the next one replaces it.
		void call((ctx) => plain.present({ json }, ctx));
	});
	/** Reports start anew: the server may not know the frame, so its value waits for the next report's claim. */
	const anew = useEffectEvent(() => {
		told.current = undefined;
		claims.current.now += 1;
	});
	const tell = useEffectEvent(() => {
		const shown = element.current;
		if (plain === undefined || shown === null) return;
		const seen: FrameSeen = {
			width: shown.clientWidth,
			height: shown.clientHeight,
			// In front: its tab, and its pane (a kept pane hidden behind another is no frame anyone sees).
			visible: document.visibilityState === "visible" && shown.checkVisibility(),
		};
		const before = told.current;
		if (before !== undefined && sameSeen(before, seen)) return;
		// Marked told once the server took it: a report that failed goes again at the next change.
		const claim = claims.current.now;
		void call((ctx) => plain.seen(seen, ctx)).then((done) => {
			if (done.kind !== "done") return;
			told.current = seen;
			if (claims.current.now !== claim || claims.current.claimed === claim) return;
			claims.current.claimed = claim;
			sendValue();
		});
	});
	// The connection back: the server may have lost the frame meanwhile (a restart, a reload of its plugin), and the
	// same snapshot stays across a reconnect, so the frame says again what it is.
	const connection = useRegistry(PageConnection);
	useEffect(() => {
		if (connection !== "connected") return;
		anew();
		tell();
	}, [connection]);
	useEffect(() => {
		const shown = element.current;
		if (plain === undefined || shown === null) return;
		anew();
		tell();
		const observer = new ResizeObserver(() => tell());
		observer.observe(shown);
		document.addEventListener("visibilitychange", tell);
		return () => {
			observer.disconnect();
			document.removeEventListener("visibilitychange", tell);
			void call((ctx) => plain.closed(ctx));
		};
	}, [plain, element]);
	// One function for as long as the frame's link: a call flips the action's `pending`, and an answer that changed with
	// it would restart the bridge's listener in the view, dropping the errors it had queued.
	const answered = useCallback(
		(answer: FrameAnswer) => {
			if (plain === undefined) return;
			void call((ctx) => plain.answer(answer, ctx)).then((done) => {
				if (done.kind === "failed") reportError("html-widgets: an answer to run was not delivered", done.error);
			});
		},
		[plain],
	);
	// Sent while a report of this link's claim succeeded; kept for the next claim otherwise.
	const present = useCallback(
		(json: string) => {
			if (frame === undefined) return;
			value.current = { frame, json };
			if (claims.current.claimed === claims.current.now) sendValue();
		},
		[frame],
	);
	return useMemo(() => ({ frame, answered, present }), [frame, answered, present]);
}

/**
 * Posts `asks` into the frame of `element` (`undefined` while its bridge doesn't listen), each once: the ids posted are
 * kept only while their asks wait.
 */
function usePostedAsks(
	asks: readonly { readonly id: string; readonly code: string }[] | undefined,
	element: RefObject<HTMLIFrameElement | null> | undefined,
): void {
	const posted = useRef(new Set<string>());
	useEffect(() => {
		if (asks === undefined || element === undefined) return;
		const waiting = new Set<string>();
		for (const { id, code } of asks) {
			waiting.add(id);
			if (posted.current.has(id)) continue;
			const message: ViewMessage = { channel: BRIDGE_CHANNEL, kind: "run", id, code };
			element.current?.contentWindow?.postMessage(message, "*");
		}
		posted.current = waiting;
	}, [asks, element]);
}

/** A new frame id: random, URL-safe. */
function newFrameId(): FrameId {
	const bytes = crypto.getRandomValues(new Uint8Array(16));
	// Made here: 32 hex digits, which `FrameId` takes.
	return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("") as FrameId;
}
