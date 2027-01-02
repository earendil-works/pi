// The virtual list for React (`free-list.ts` is the list). Each row is drawn by React into an element of the list's through a
// portal, so a row stays in the app's tree, with its contexts and its state, while its element comes and goes. Rows let
// go of are kept whole for a while: coming back is putting the element in again, with no React.

import { ArrowDownwardIcon } from "@earendil-works/pi-roam/v1/web";
import { IconButton } from "@earendil-works/elanor-react";
import { memo, type ReactNode, useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import column from "../../../plugins/transcript/column.module.css";
import { colorFrame, plainAgain } from "../../../plugins/transcript/code-ahead.ts";
import { tokenMs } from "../../../plugins/transcript/list/glide.ts";
import { listNearness, NearContext } from "../../../plugins/transcript/list/near.ts";
import app from "../../../plugins/transcript/list/plain-list.module.css";
import type { ListProps } from "../../plug.ts";
import { answerOf, contentOf, saidOf, textOf as wordsOf } from "../../../plugins/transcript/content.ts";
import { FreeList } from "./free-list.ts";
import { Guesses } from "./guess.ts";
import { lighterProse } from "./prose.ts";
import styles from "./virtual.module.css";

/** Rows let go of that are kept whole, those longest away thrown out first. */
const KEPT_ROWS = 300;
/** Older entries are asked for within this many views of the first row. */
const EARLIER_WITHIN = 30;
/** Room above the first row, clear of the fade. */
const BEFORE = 32;

/** For comparing on a Mac: `?v=flat` (no layer for each row), `v=bare` (nothing prepared), `v=kept20` (rows stay 20 views around), `v=prose` (`prose.ts`). */
const V = new URLSearchParams(location.search).get("v")?.split(",") ?? [];
const number = (name: string) => {
	const found = V.find((each) => each.startsWith(name));
	return found === undefined ? undefined : Number(found.slice(name.length));
};
/** `v=run50`: the steps between the page's frames are drawn by the compositor, 50 % of each ahead. */
const RUN = number("run");
/** `v=even256`: each row's layer is a multiple of 256 px high. */
const EVEN = number("even");

if (V.includes("prose")) lighterProse();
if (V.includes("prose2")) lighterProse(false);

/** The list shown last, for the bench. */
export const shown: { list: FreeList | undefined } = { list: undefined };

type AnyRow = { readonly key: string; readonly kind?: string };
type Visit = NonNullable<ListProps["reveal"]>["visit"];

export function Virtual<R extends AnyRow>(props: ListProps<R> & { readonly wheel: "native" | "held" }) {
	const { rows, renderRow, wheel } = props;
	// Every row's element there is, drawn or kept, in the order they were last drawn.
	const [elements, setElements] = useState<ReadonlyMap<string, HTMLElement>>(() => new Map());
	const latest = useRef({ props, elements });
	const list = useRef<FreeList>(undefined);
	const [away, setAway] = useState(false);
	const [near] = useState(listNearness);
	const byKey = useMemo(() => new Map(rows.map((row) => [row.key, row])), [rows]);
	const known = useRef(byKey);
	// A message shown for this visit, and the chrome putting the list back (page.md, "A list keeps its reader's row").
	const placing = useRef<() => void>(() => {});
	const visiting = useRef({
		visit: undefined as Visit | undefined,
		ready: false,
		repeating: false,
		here: undefined as Visit | undefined,
		seeking: undefined as { readonly key: string; readonly abort: AbortController } | undefined,
		named: undefined as { readonly element: HTMLElement; readonly anchor: string } | undefined,
	});
	useLayoutEffect(() => {
		latest.current.props = props;
		known.current = byKey;
	});

	const attach = useCallback(
		(scroller: HTMLDivElement | null) => {
			if (scroller === null) return;
			const drawn = new Set<string>();
			const guesses = new Guesses();
			const width = () => Math.min(768, scroller.clientWidth - (scroller.clientWidth > 672 ? 64 : 24));
			let pins = new Set<string>();
			const show = (now: ReadonlyMap<string, HTMLElement>) => {
				latest.current.elements = now;
				setElements(now);
			};
			const marks = new MutationObserver(() => placing.current());
			const made = new FreeList(
				scroller,
				{
					draw(keys, aside) {
						const now = new Map(latest.current.elements);
						let fresh = false;
						const out = keys.map((key) => {
							drawn.add(key);
							let element = now.get(key);
							if (element === undefined) {
								element = document.createElement("div");
								element.className = `${styles.row} ${column.column}${V.includes("flat") ? "" : ` ${styles.layer}`}`;
								fresh = true;
							}
							// In the list before React fills it: what looks for the list around it finds it.
							aside.append(element);
							// The latest drawn last: the first ones are thrown out first.
							now.delete(key);
							now.set(key, element);
							const row = known.current.get(key);
							if (row !== undefined) element.dataset.scrollAnchor = latest.current.props.anchorOf(row as R);
							return element;
						});
						if (fresh) flushSync(() => show(now));
						else latest.current.elements = now;
						return out;
					},
					drop(key) {
						drawn.delete(key);
						const element = latest.current.elements.get(key);
						if (element !== undefined) plainAgain(scroller, element);
					},
					guess(key) {
						const row = known.current.get(key);
						return guesses.of(row?.kind ?? "", textOf(row), width());
					},
					measured(key, height) {
						const row = known.current.get(key);
						(globalThis as { guessed?: unknown[] }).guessed?.push([row?.kind, guesses.of(row?.kind ?? "", textOf(row), width()), height]);
						guesses.learn(row?.kind ?? "", textOf(row), width(), height);
					},
					ready: (key) => latest.current.elements.has(key),
					pinned: () => pins,
				},
				{
					before: BEFORE,
					after: 0,
					wheel,
					more: () => latest.current.props.earlier,
					prepare: V.includes("bare") ? [0, 0] : [20, 8],
					kept: number("kept") ?? (RUN === undefined ? undefined : 1.5),
					ahead: number("ahead") ?? (RUN === undefined ? undefined : 1.5),
					layers: EVEN === undefined ? undefined : { step: EVEN, className: styles.even! },
					between: RUN === undefined ? undefined : RUN / 100,
					moved() {
						const visit = latest.current.props.reveal?.visit;
						if (scroller.dataset.restoring === undefined && visit !== undefined && !visit.isPlaced()) visit.placed();
					},
					stepped(now) {
						placing.current();
						colorFrame(scroller, now.speed, now.speed === 0 ? 600 : 120);
						setAway(!now.following);
						const { earlier, onEarlier, deferEarlier } = latest.current.props;
						if (earlier && !deferEarlier && now.rowsAbove < EARLIER_WITHIN * now.view) onEarlier();
						if (now.speed !== 0 || latest.current.elements.size - drawn.size <= KEPT_ROWS) return;
						// At rest: what was away longest goes, a few at a time.
						const left = new Map(latest.current.elements);
						let gone = 0;
						for (const key of latest.current.elements.keys()) {
							if (gone === 20) break;
							if (drawn.has(key)) continue;
							left.delete(key);
							gone++;
						}
						show(left);
					},
				},
			);
			list.current = made;
			shown.list = made;
			placing.current = () => place(made, scroller);
			marks.observe(scroller, { attributes: true, attributeFilter: ["data-restoring", "data-scroll-wanted"] });
			const place = (at: FreeList, element: HTMLElement) => {
				const v = visiting.current;
				const { reveal, rows: all, anchorOf, anchorAliasOf, restoreAnchor, deferEarlier, onEarlier } = latest.current.props;
				const visit = reveal?.visit;
				if (v.visit !== visit) {
					// Closing the phone's drawer can start a saved restore just before the same hit renews the screen.
					v.repeating = visit !== undefined && v.visit?.entry === visit.entry;
					v.visit = visit;
					v.ready = false;
					// The chrome starts a saved restore first.
					if (visit !== undefined)
						requestAnimationFrame(() => {
							if (v.visit !== visit) return;
							v.ready = true;
							placing.current();
						});
				}
				if (element.clientHeight === 0) return;
				const restoring = element.dataset.restoring;
				const waits = reveal?.key !== undefined && !reveal.visit.isPlaced();
				if (v.repeating && visit?.isPlaced() && restoring === undefined) v.repeating = false;
				const putBack = !v.repeating && restoring !== undefined && restoring !== "end";
				const toEnd = !v.repeating && restoring === "end" && !(visit !== undefined && (waits || v.here === visit));
				if ((putBack || toEnd) && waits && !reveal.visit.resume) reveal.visit.placed();
				if (toEnd) {
					if (!at.following) at.put("end");
				} else if (putBack) {
					if (at.following) at.yield();
				} else if (waits && v.ready) {
					const row = all.find((each) => anchorOf(each) === reveal.key);
					if (row !== undefined) {
						// A quarter of the view down, as the message before it says where one is.
						at.put({ key: row.key, offset: Math.round(at.view / 4) });
						v.here = reveal.visit;
						reveal.visit.placed();
					}
				}
				// The row the chrome puts the list back by: brought among the rows, and where it lies is said, so the chrome
				// scrolls there and the list draws it.
				const wanted = element.dataset.scrollWanted;
				if (v.seeking !== undefined && v.seeking.key !== wanted) {
					v.seeking.abort.abort();
					v.seeking = undefined;
				}
				if (v.named !== undefined && v.named.anchor !== wanted) {
					const own = all.find((each) => latest.current.elements.get(each.key) === v.named!.element);
					if (own !== undefined) v.named.element.dataset.scrollAnchor = anchorOf(own);
					v.named = undefined;
				}
				if (wanted === undefined) {
					delete element.dataset.scrollWantedAt;
					return;
				}
				const sameName = all.filter((each) => anchorAliasOf(each) === wanted);
				const row = all.find((each) => anchorOf(each) === wanted) ?? (sameName.length === 1 ? sameName[0] : undefined);
				if (row === undefined) {
					delete element.dataset.scrollWantedAt;
					if (v.seeking !== undefined || (visit?.resume && !visit.isPlaced())) return;
					const abort = new AbortController();
					if (restoreAnchor(wanted, abort.signal)) v.seeking = { key: wanted, abort };
					else if (!deferEarlier) onEarlier();
					return;
				}
				const drawnRow = drawn.has(row.key) ? latest.current.elements.get(row.key) : undefined;
				if (drawnRow !== undefined && drawnRow.dataset.scrollAnchor !== wanted) {
					// Left while it was written, under the name it had then.
					drawnRow.dataset.scrollAnchor = wanted;
					v.named = { element: drawnRow, anchor: wanted };
				}
				const said = String(at.positionOf(row.key));
				if (element.dataset.scrollWantedAt !== said) element.dataset.scrollWantedAt = said;
			};
			// Rows a selection spans stay, and the one the focus is in.
			const pin = () => {
				const selection = document.getSelection();
				const keys = new Set<string>();
				const rowOf = (node: Node | null) =>
					(node instanceof Element ? node : (node?.parentElement ?? null))?.closest<HTMLElement>("[data-row-key]") ?? null;
				const from = selection?.isCollapsed === false ? rowOf(selection.anchorNode) : null;
				const to = selection?.isCollapsed === false ? rowOf(selection.focusNode) : null;
				if (from !== null && to !== null && made.rows.contains(from) && made.rows.contains(to)) {
					const all = [...made.rows.querySelectorAll<HTMLElement>(":scope > * > [data-row-key]")];
					const ends = [all.indexOf(from), all.indexOf(to)].sort((a, b) => a - b);
					for (const row of all.slice(ends[0], ends[1]! + 1)) keys.add(row.dataset.rowKey!);
				}
				const focused = rowOf(document.activeElement);
				if (focused !== null && made.rows.contains(focused)) keys.add(focused.dataset.rowKey!);
				pins = keys;
			};
			document.addEventListener("selectionchange", pin);
			scroller.addEventListener("focusin", pin);
			scroller.addEventListener("focusout", pin);
			for (const box of made.boxes) box.classList.add(column.host!);
			made.rows.dataset.selectable = "";
			const stopNear = near.attach(scroller);
			latest.current.props.scrollerRef?.(scroller);
			return () => {
				document.removeEventListener("selectionchange", pin);
				scroller.removeEventListener("focusin", pin);
				scroller.removeEventListener("focusout", pin);
				stopNear();
				marks.disconnect();
				placing.current = () => {};
				visiting.current.seeking?.abort.abort();
				visiting.current.seeking = undefined;
				made.stop();
				latest.current.elements = new Map();
				list.current = undefined;
				if (shown.list === made) shown.list = undefined;
				latest.current.props.scrollerRef?.(null);
			};
		},
		[near, wheel],
	);

	// The list's turn comes right after React's commit, still before the frame paints: it draws by `flushSync`.
	useLayoutEffect(() => {
		const keys = rows.map((row) => row.key);
		const { elements: now, props: given } = latest.current;
		for (const row of rows) {
			const element = now.get(row.key);
			const anchor = given.anchorOf(row);
			if (element !== undefined && element.dataset.scrollAnchor !== anchor) element.dataset.scrollAnchor = anchor;
		}
		queueMicrotask(() => {
			list.current?.setRows(keys);
			placing.current();
		});
	}, [rows]);
	useLayoutEffect(() => {
		if (props.reveal !== undefined) queueMicrotask(() => placing.current());
	}, [props.reveal]);

	const drawnRows: ReactNode[] = [];
	for (const [key, element] of elements) {
		const row = byKey.get(key);
		if (row === undefined) continue;
		const visit = props.reveal !== undefined && props.anchorOf(row) === props.reveal.key ? props.reveal.visit : undefined;
		if (visit === undefined) delete element.dataset.revealEntry;
		else element.dataset.revealEntry = String(visit.entry);
		drawnRows.push(<Row key={key} element={element} renderRow={renderRow} row={row} visit={visit} />);
	}
	return (
		<div className={app.list}>
			<div className={styles.scroller} data-transcript-scroller="" data-follows-end="" data-rows="near" ref={attach} tabIndex={-1} />
			<NearContext value={near.nearness}>{drawnRows}</NearContext>
			<div className={app.fade} aria-hidden="true" />
			<div className={app.actions}>
				<span className={app.toEnd} data-shown={away ? "" : undefined} data-transcript-to-end="">
					<IconButton
						aria-label={props.toEndLabel}
						density="default"
						hierarchy="secondary"
						onClick={() => {
							const made = list.current;
							made?.glideToEnd(tokenMs(made.scroller, "--semantic-transition-movement-scroll-duration"));
						}}
						onPointerDown={(event) => event.preventDefault()}
						tabIndex={away ? 0 : -1}
					>
						<ArrowDownwardIcon />
					</IconButton>
				</span>
			</div>
		</div>
	);
}

/** A row's text, for its guess: a message's, an answer's, or a block's. */
function textOf(row: AnyRow | undefined): string | undefined {
	if (row === undefined) return undefined;
	if ("text" in row && typeof row.text === "string") return row.text;
	const entry = (row as { entry?: { model?: readonly unknown[] } }).entry;
	if (row.kind === "answer") return answerOf(entry!.model![0] as never).text;
	if (row.kind === "user") return wordsOf(saidOf(entry as never, contentOf(entry as never)).content);
	return undefined;
}

/** One row in its element: drawn again only as what it shows changes. */
const Row = memo(function Row<R extends AnyRow>(props: {
	readonly row: R;
	readonly element: HTMLElement;
	readonly visit: Visit | undefined;
	readonly renderRow: (row: R, visit: object | undefined) => ReactNode;
}) {
	return createPortal(props.renderRow(props.row, props.visit), props.element);
}) as <R extends AnyRow>(props: {
	readonly row: R;
	readonly element: HTMLElement;
	readonly visit: Visit | undefined;
	readonly renderRow: (row: R, visit: object | undefined) => ReactNode;
}) => ReactNode;
