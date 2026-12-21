// A view taller than the window (test code, `plugins/chrome/test/`): `roam-test-tall-view.tall` and
// `roam-test-tall-view.other` on every workspace, in the main area, and `roam-test-tall-view.whole` taking the whole page,
// each a column of numbered rows (`data-tall-row`, 40 px each) under a sticky head (`data-tall-sticky`), with a control
// after them (`data-tall-field`), for the frame's scrolling. A view draws the rows the root's `data-tall-rows` names
// when it mounts (100 without), and as many as a `tall-view.rows` event names later (content that comes after the page
// drew); it writes its piece (one segment) in place as a `tall-view.piece` event names, and as it mounts (from a layout
// effect) the one the root's `data-tall-piece-at-mount` names; its root names its piece (`data-tall-piece`), and at the
// piece `plain` it draws no control; and marks its root `data-tall-listening` once it hears both; with
// `data-tall-sideways` on the root, a row 3000 px wide (`data-tall-wide`); with `data-tall-with-pane`, a pane of its
// own above the head, 200 px high, scrolling 50 lines (`data-tall-pane`); at a `tall-view.prose` event, which marks the
// root `data-tall-with-prose` for the views mounted later, 30 paragraphs wrapping with the window's width above the
// head (`data-tall-paragraph`). A mark placed absolutely at the main area's top (`data-tall-mark`, its text kept as
// written) changes nothing of the view's size wherever it goes. A page hold goes to the path a `tall-view.go` event
// names (`navigate`: a step through the page's history owner), or to a `tall-view.redirect` event's in place of where
// the page is (`redirect`), once it marks the root `data-tall-go`.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import {
	navigate,
	pageHold,
	type RouteShape,
	redirect,
	type WorkspaceViewProps,
	workspaceView,
} from "@earendil-works/pi-roam/v1/web";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { tallViewPlugin } from "./plugin.ts";

const messages = tallViewPlugin.messages({ en: { tall: "Tall", other: "Other tall", whole: "Tall page" } });

/** A view's piece: one segment, or none. */
const PIECE: RouteShape<string | undefined> = {
	parse: (segments) => ({ value: segments[0], inner: segments.slice(1) }),
	format: (value) => (value === undefined ? [] : [value]),
};

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	workspaceView(self, {
		id: tallViewPlugin.view("tall"),
		title: messages.message("tall"),
		component: Tall,
		route: PIECE,
	});
	workspaceView(self, {
		id: tallViewPlugin.view("other"),
		title: messages.message("other"),
		component: Tall,
		route: PIECE,
	});
	workspaceView(self, {
		id: tallViewPlugin.view("whole"),
		title: messages.message("whole"),
		component: Tall,
		route: PIECE,
		area: "page",
	});
	pageHold(self, Go);
});

/** Goes to the path of each `tall-view.go` event, and in place to each `tall-view.redirect` event's. Renders nothing. */
function Go() {
	useEffect(() => {
		const go = (event: Event) => navigate((event as CustomEvent<string>).detail);
		const replace = (event: Event) => redirect((event as CustomEvent<string>).detail);
		window.addEventListener("tall-view.go", go);
		window.addEventListener("tall-view.redirect", replace);
		document.documentElement.dataset.tallGo = "";
		return () => {
			window.removeEventListener("tall-view.go", go);
			window.removeEventListener("tall-view.redirect", replace);
			delete document.documentElement.dataset.tallGo;
		};
	}, []);
	return null;
}

/** The rows, their sticky head, the control after them and the mark. */
function Tall({ workspace, route }: WorkspaceViewProps<readonly [], string | undefined>) {
	const [rows, setRows] = useState(() => Number(document.documentElement.dataset.tallRows ?? 100));
	const [wide] = useState(() => document.documentElement.dataset.tallSideways !== undefined);
	const [pane] = useState(() => document.documentElement.dataset.tallWithPane !== undefined);
	const [prose, setProse] = useState(() => document.documentElement.dataset.tallWithProse !== undefined);
	const root = useRef<HTMLDivElement>(null);
	// biome-ignore lint/correctness/useExhaustiveDependencies: once, as it mounts.
	useLayoutEffect(() => {
		const piece = document.documentElement.dataset.tallPieceAtMount;
		if (piece !== undefined && route.value !== piece) route.replace(piece);
	}, []);
	useEffect(() => {
		const set = (event: Event) => setRows((event as CustomEvent<number>).detail);
		const write = (event: Event) => route.replace((event as CustomEvent<string>).detail);
		const paragraphs = () => {
			document.documentElement.dataset.tallWithProse = "";
			setProse(true);
		};
		window.addEventListener("tall-view.prose", paragraphs);
		window.addEventListener("tall-view.rows", set);
		window.addEventListener("tall-view.piece", write);
		root.current!.dataset.tallListening = "";
		return () => {
			window.removeEventListener("tall-view.rows", set);
			window.removeEventListener("tall-view.piece", write);
			window.removeEventListener("tall-view.prose", paragraphs);
		};
	}, [route]);
	return (
		// No scroll anchoring: the browser's anchoring moved a position the tests set by a pixel at times, as the page
		// drew around it, and the tests compare positions exactly.
		<div data-tall={workspace} data-tall-piece={route.value ?? ""} ref={root} style={{ overflowAnchor: "none" }}>
			{pane ? (
				<div data-tall-pane="" style={{ blockSize: "200px", overflow: "auto" }}>
					{Array.from({ length: 50 }, (_, line) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: the lines are their numbers.
						<p key={line} style={{ margin: 0 }}>
							line {line}
						</p>
					))}
				</div>
			) : null}
			{prose
				? Array.from({ length: 30 }, (_, line) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: the paragraphs are their numbers.
						<p data-tall-paragraph="" key={line} style={{ margin: 0 }}>
							{"words wrapping with the window's width ".repeat(12)}
						</p>
					))
				: null}
			<p data-tall-sticky="" style={{ position: "sticky", top: 0, margin: 0, background: "Canvas" }}>
				head
			</p>
			{wide ? <p data-tall-wide="" style={{ inlineSize: "3000px", blockSize: "40px", margin: 0 }} /> : null}
			{Array.from({ length: rows }, (_, row) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: the rows are their numbers.
				<p data-tall-row={row} key={row} style={{ blockSize: "40px", margin: 0 }}>
					{row}
				</p>
			))}
			{/* A button, not an input: React writes an input's name again at each render, a change the tests of a restore
			waiting would take for the content's. */}
			{route.value === "plain" ? null : (
				<button data-tall-field="" type="button">
					field
				</button>
			)}
			<p data-tall-mark="" style={{ position: "absolute", top: 0, margin: 0, whiteSpace: "pre" }}>
				mark
			</p>
		</div>
	);
}
