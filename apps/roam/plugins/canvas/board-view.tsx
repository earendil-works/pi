// The board kind's view (`BoardView`), as a widget's canvas: a bar along the top (`toolbar.tsx`: the tools, colours and
// widths, who is here, undo and redo, Clear for an Admin) over the board, live, every item as SVG through the camera.
// The others' cursors and strokes in progress show as they move, each person in a colour of their own (`live.ts`). A
// drawer draws with the pen, writes texts and erases; each stroke, text and erase is one undo entry of their own
// (`undo.ts`), kept on the device. Two fingers, the wheel, Space or the middle button pan, a pinch or Ctrl/⌘ and the
// wheel zoom; the camera is kept per person and board (`camera.ts`), fitted to the board once when there is none.

import { uuidv7 } from "@earendil-works/pi-roam/v1";
import {
	type Access,
	ConfirmSheet,
	ErrorLine,
	type ThingViewProps,
	useAction,
	useCommand,
	useMessages,
	usePageSlot,
} from "@earendil-works/pi-roam/v1/web";
import { type CSSProperties, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import styles from "./board.module.css";
import { BoardCamera, type Camera, fitted, ZOOM_MAX, ZOOM_MIN, zoomedAt } from "./camera.ts";
import { boardPointOf } from "./caret.ts";
import {
	FitCommand,
	RedoCommand,
	TOOL_COMMANDS,
	type Tool,
	UndoCommand,
	ZoomInCommand,
	ZoomOutCommand,
	ZoomResetCommand,
} from "./commands.ts";
import {
	type BoardId,
	type BoardKind,
	ITEMS_PER_CALL,
	type Item,
	type ItemId,
	type ItemStyle,
	type NewItem,
	REACH,
	type Rect,
	type Viewer,
} from "./contract.ts";
import { newItemOf } from "./drawn.ts";
import { type BoardPoint, boundsOf } from "./geometry.ts";
import { asNew, useGestures } from "./gestures.ts";
import { ItemSvg, STROKE_WIDTH } from "./items-svg.tsx";
import { type Other, useLive } from "./live.ts";
import { messages } from "./messages.ts";
import { SendToAgent } from "./send.tsx";
import { SharedTextEditor } from "./shared-text.tsx";
import { type Editing, TextEditor, type Written } from "./text-editor.tsx";
import { Bar } from "./toolbar.tsx";
import {
	asApplied,
	BoardUndo,
	done as doneOnce,
	NO_STACKS,
	redo,
	type UndoEntry,
	type Undoer,
	undo,
	withDone,
} from "./undo.ts";

/** What the view reads: the board's items and who has it open, in the hold's first answer. */
export const BOARD_READ = ["items", "here"] as const;

/** A board's Draw, as the view acts on it. */
type Draw = Access<typeof BoardKind.contract, "draw">;

/** A board's Wipe. */
type Wipe = Access<typeof BoardKind.contract, "wipe">;

/** A board's Read. */
type Read = Access<typeof BoardKind.contract, "read">;

/** The look a drawer starts with. */
const FIRST_STYLE: ItemStyle = { color: "ink", stroke: "medium", fill: "none" };

/** How high a new text is, in board units. */
const TEXT_SIZE = 24;

/** The board view (`BoardView`). */
export function BoardScreen({ workspace, thing, held }: ThingViewProps<typeof BoardKind, typeof BOARD_READ>) {
	return (
		<Board
			board={thing}
			draw={held.can.draw}
			here={held.data.here}
			read={held.can.read}
			rows={held.data.items.rows}
			wipe={held.can.wipe}
			workspace={workspace}
		/>
	);
}

/** The board itself (see the file's head). */
function Board(props: {
	readonly workspace: ThingViewProps<typeof BoardKind, typeof BOARD_READ>["workspace"];
	readonly board: BoardId;
	readonly rows: readonly Item[];
	readonly here: readonly Viewer[];
	readonly read: Read | undefined;
	readonly draw: Draw | undefined;
	readonly wipe: Wipe | undefined;
}) {
	const { board, rows, draw } = props;
	const { t } = useMessages(messages);
	const element = useRef<HTMLDivElement>(null);
	const [stored, setStored] = usePageSlot(BoardCamera, board);
	const [camera, setCamera] = useCameraOf(stored, setStored, rows, element);
	const [stacks, setStacks] = usePageSlot(BoardUndo, board);
	const [tool, setTool] = useState<Tool>("pen");
	const [asking, setAsking] = useState(false);
	// The text item whose shared editor is open (its id): its row follows the board, so the editor moves with it.
	const [sharing, setSharing] = useState<ItemId | undefined>(undefined);
	// Whose view this one follows (their key): the camera shows what theirs does, until this person moves it.
	const [following, setFollowing] = useState<string | undefined>(undefined);
	// Where the pointer is on the board (`null`: off it), for the view's look.
	const pointer = useRef<BoardPoint | null>(null);
	const latestCamera = useRef<Camera>({ x: 0, y: 0, zoom: 1 });
	const live = useLive({
		workspace: props.workspace,
		board,
		here: props.here,
		read: props.read,
		draw,
		look: () => ({ viewport: viewportOf(latestCamera.current, element.current), cursor: pointer.current }),
	});
	const [style, setStyle] = useState<ItemStyle>(FIRST_STYLE);
	const [adding, setAdding] = useState<readonly NewItem[]>([]);
	const [editing, setEditing] = useState<Writing | undefined>(undefined);
	const action = useAction(draw);
	const undoer = useMemo(() => (draw === undefined ? undefined : undoerOf(draw)), [draw]);
	/** Does `entry` through the board, and keeps it as the person's last gesture once it applied. */
	const apply = useCallback(
		(entry: UndoEntry) => {
			if (undoer === undefined) return;
			if (entry.kind === "add") setAdding((now) => [...now, ...entry.items]);
			void action
				.overlap((ctx) => doneOnce(entry, undoer(ctx)))
				.then((result) => {
					if (entry.kind === "add") {
						setAdding((now) => now.filter((item) => !entry.items.includes(item)));
						// The strokes the others saw drawn: done, their rows on the board (or dropped).
						for (const item of entry.items) {
							if (item.body.kind === "pencil")
								live.strokeDone(item.id, result.kind === "done" ? "end" : "cancel");
						}
					}
					// Kept to undo as far as it applied: an erase of items someone erased first keeps nothing to put back.
					const applied = result.kind === "done" ? asApplied(entry, result.value) : undefined;
					if (applied !== undefined) setStacks((now) => withDone(now ?? NO_STACKS, applied));
				});
		},
		[action, undoer, setStacks, live.strokeDone],
	);
	const done = stacks ?? NO_STACKS;
	const onUndo = useCallback(() => {
		const entry = done.done.at(-1);
		if (entry === undefined || undoer === undefined) return;
		void action
			.run((ctx) => undo(entry, undoer(ctx)))
			.then((result) => {
				if (result.kind === "done") setStacks((now) => moved(now ?? NO_STACKS, "done", "undone"));
			});
	}, [action, done, undoer, setStacks]);
	const onRedo = useCallback(() => {
		const entry = done.undone.at(-1);
		if (entry === undefined || undoer === undefined) return;
		void action
			.run((ctx) => redo(entry, undoer(ctx)))
			.then((result) => {
				if (result.kind === "done") setStacks((now) => moved(now ?? NO_STACKS, "undone", "done"));
			});
	}, [action, done, undoer, setStacks]);
	const items = useMemo(() => withAdding(rows, adding), [rows, adding]);
	const onText = useCallback(
		(at: BoardPoint, item: Item | undefined) => {
			if (draw === undefined) return;
			// An existing text opens its shared editor (everyone's typing merged live); a new one is written alone first.
			if (item !== undefined && item.body.kind === "text") {
				setSharing(item.id);
				return;
			}
			// Minted now: the others see the text written under the id its row will have.
			setEditing({
				at,
				size: TEXT_SIZE,
				text: "",
				width: undefined,
				item: undefined,
				color: style.color,
				id: uuidv7() as ItemId,
			});
		},
		[draw, style.color],
	);
	/** A text written: a new one added, an existing one rewritten (or erased, emptied), each one undo entry. */
	const onWritten = (written: Written) => {
		const now = editing;
		setEditing(undefined);
		if (now === undefined) return;
		const { item } = now;
		if (item === undefined) {
			if (written.text === "") {
				live.strokeDone(now.id, "cancel");
				return;
			}
			apply({ kind: "add", items: [{ ...typedItem(now, written), id: now.id }] });
			live.strokeDone(now.id, "end");
			return;
		}
		if (item.body.kind !== "text" || written.text === item.body.text) return;
		if (written.text === "") {
			apply({ kind: "erase", items: [asNew(item)] });
			return;
		}
		apply({
			kind: "change",
			before: [{ item: item.id, text: item.body.text, h: item.h }],
			after: [{ item: item.id, text: written.text, h: written.h }],
		});
	};
	/** The text being written as it stands, shown to the others as it is typed. */
	const onTyped = useCallback(
		(written: Written) => {
			if (editing === undefined || written.text === "") return;
			live.shapeTo({ ...typedItem(editing, written), id: editing.id });
		},
		[editing, live.shapeTo],
	);
	// The shared editor's item as the board has it now; gone (erased by someone), the editor closes.
	const sharedItem = sharing === undefined ? undefined : items.find(({ id }) => id === sharing);
	const closeSharing = useCallback(() => setSharing(undefined), []);
	// The shared text's words as they change, shown to the others who don't have it open; done as it closes.
	const sharedTyped = useCallback(
		(text: string) => {
			if (sharedItem === undefined || sharedItem.body.kind !== "text" || text === "") return;
			live.shapeTo({ ...asNew(sharedItem), body: { ...sharedItem.body, text } });
		},
		[sharedItem, live.shapeTo],
	);
	const sharedOpen = sharing;
	useEffect(() => {
		if (sharedOpen === undefined) return;
		return () => live.strokeDone(sharedOpen, "end");
	}, [sharedOpen, live.strokeDone]);
	// The caret of the text being written, as the person's cursor: the others see it at the character typed at.
	const onCaret = useCallback(
		(at: { readonly x: number; readonly y: number }) => {
			const paper = element.current?.getBoundingClientRect();
			if (paper === undefined) return;
			const point = boardPointOf(at, paper, latestCamera.current);
			pointer.current = point;
			live.pointAt(point);
		},
		[live.pointAt],
	);
	const panning = useSpaceHeld();
	const { state, handlers, onWheel } = useGestures({
		tool,
		style,
		items,
		camera,
		setCamera,
		drawing: draw !== undefined,
		panning,
		onDone: apply,
		onText,
		writing: editing !== undefined || sharing !== undefined,
		onPoint: (at) => {
			pointer.current = at;
			live.pointAt(at);
		},
		onStroke: live.strokeTo,
		onStrokeCancel: (item) => live.strokeDone(item, "cancel"),
	});
	latestCamera.current = camera;
	const followed = following === undefined ? undefined : live.others.find(({ key }) => key === following);
	const followedView = followed?.viewport;
	// The followed view by value: a new `here` with the same viewport moves nothing.
	const viewKey = followedView === undefined ? "" : JSON.stringify(followedView);
	const gone = followed === undefined;
	useLayoutEffect(() => {
		if (following === undefined) return;
		// They left: following ends.
		if (gone) {
			setFollowing(undefined);
			return;
		}
		const box = element.current?.getBoundingClientRect();
		if (viewKey === "" || box === undefined || box.width === 0) return;
		const view = JSON.parse(viewKey) as Rect;
		setCamera(() => shownAs(view, box.width, box.height));
	}, [following, gone, viewKey, setCamera]);
	// The wheel and Safari's pinch over the board move the board alone, never the page (a passive listener can't stop
	// the page zooming, so the view listens itself).
	const wheel = useRef(onWheel);
	wheel.current = onWheel;
	const stopFollowing = useRef(() => setFollowing(undefined));
	useLayoutEffect(() => {
		const section = element.current;
		if (section === null) return;
		const onBoardWheel = (event: WheelEvent) => {
			event.preventDefault();
			stopFollowing.current();
			wheel.current(event, section.getBoundingClientRect());
		};
		const stop = (event: Event) => event.preventDefault();
		section.addEventListener("wheel", onBoardWheel, { passive: false });
		section.addEventListener("gesturestart", stop);
		section.addEventListener("gesturechange", stop);
		return () => {
			section.removeEventListener("wheel", onBoardWheel);
			section.removeEventListener("gesturestart", stop);
			section.removeEventListener("gesturechange", stop);
		};
	}, []);
	const zoomBy = (factor: number) => setCamera((now) => zoomedAt(now, factor, centreOf(element.current)));
	const fit = () => {
		const box = element.current?.getBoundingClientRect();
		setCamera(() => fitted(boundsOf(items), box?.width ?? 0, box?.height ?? 0));
	};
	for (const each of Object.keys(TOOL_COMMANDS) as Tool[]) {
		// biome-ignore lint/correctness/useHookAtTopLevel: the tools are a fixed list, the same hooks every render.
		useCommand(TOOL_COMMANDS[each], draw !== undefined ? () => setTool(each) : undefined);
	}
	// Off while a write is out: an undo then would be refused as busy, or move whatever entry is last when it settles.
	useCommand(UndoCommand, done.done.length > 0 && draw !== undefined && !action.pending ? onUndo : undefined);
	useCommand(RedoCommand, done.undone.length > 0 && draw !== undefined && !action.pending ? onRedo : undefined);
	useCommand(FitCommand, fit);
	useCommand(ZoomInCommand, () => zoomBy(1.25));
	useCommand(ZoomOutCommand, () => zoomBy(1 / 1.25));
	useCommand(ZoomResetCommand, () => zoomBy(1 / camera.zoom));
	// A text being written shows in its field alone (a shared one in its editor); one another writes shows as they type
	// it, in place of its row.
	const editedId = editing?.item?.id ?? sharing;
	const typedIds = useMemo(
		() => new Set(live.others.flatMap((other) => other.shapes.filter(isText).map(({ id }) => id))),
		[live.others],
	);
	const shown = useMemo(
		() => items.filter(({ id }) => id !== editedId && !typedIds.has(id)),
		[items, editedId, typedIds],
	);
	// The board's items drawn once per change of them: the others' cursors and strokes move often, the items seldom.
	const erasing = state.erasing;
	const layer = useMemo(
		() => shown.map((item) => <ItemSvg faded={erasing.has(item.id)} item={item} key={item.id} />),
		[shown, erasing],
	);
	// What is on the board already: another's draft whose row arrived is drawn by its row alone (its `end` may be lost).
	const onBoard = useMemo(() => new Set(items.map(({ id }) => id)), [items]);
	const cursor = state.grabbing ? "grabbing" : panning ? "grab" : draw === undefined ? "default" : tool;
	return (
		<section aria-label={t("board")} className={styles.board} data-canvas="">
			<Bar
				drawing={draw !== undefined}
				onClear={props.wipe === undefined ? undefined : () => setAsking(true)}
				onRedo={done.undone.length > 0 && !action.pending ? onRedo : undefined}
				onStyle={(patch) => setStyle((now) => ({ ...now, ...patch }))}
				onTool={setTool}
				onUndo={done.done.length > 0 && !action.pending ? onUndo : undefined}
				following={following}
				onFollow={setFollowing}
				present={live.present}
				send={
					props.read === undefined ? null : (
						<SendToAgent read={props.read} region={() => viewportOf(camera, element.current)} />
					)
				}
				style={style}
				tool={tool}
			/>
			<div className={styles.paper} ref={element} style={gridOf(camera)}>
				<svg
					aria-label={t("board")}
					className={styles.surface}
					data-canvas-surface=""
					data-cursor={cursor}
					onPointerLeave={() => {
						pointer.current = null;
					}}
					role="img"
					{...handlers}
					onPointerDown={(event) => {
						// A press of the person's own takes the camera back, and closes a shared text's editor.
						setFollowing(undefined);
						setSharing(undefined);
						handlers.onPointerDown(event);
					}}
				>
					<g transform={`scale(${camera.zoom}) translate(${-camera.x} ${-camera.y})`}>
						{layer}
						{state.drafts.map((draft) => (
							<ItemSvg item={draft} key={draft.id} />
						))}
						{live.others.map((other) => (
							<OthersStrokes key={other.key} onBoard={onBoard} other={other} />
						))}
						{live.others.flatMap((other) =>
							other.shapes
								.filter(({ id }) => id !== editedId)
								.map((item) => <ItemSvg faded={!isText(item)} item={item} key={item.id} />),
						)}
					</g>
				</svg>
				{live.others.map((other) =>
					other.cursor === undefined ? null : <Cursor camera={camera} key={other.key} other={other} />,
				)}
				{sharedItem === undefined ? null : (
					<SharedTextEditor
						board={board}
						camera={camera}
						item={sharedItem}
						onCaret={onCaret}
						onClose={closeSharing}
						onTyped={sharedTyped}
						workspace={props.workspace}
						writable={draw !== undefined}
					/>
				)}
				{editing === undefined ? null : (
					<TextEditor
						camera={camera}
						color={editing.color}
						editing={editing}
						onCaret={onCaret}
						onDone={onWritten}
						onTyped={onTyped}
					/>
				)}
				{rows.length === 0 && adding.length === 0 ? (
					<p className={styles.note}>{draw === undefined ? t("viewOnly") : t("empty")}</p>
				) : null}
				{action.error === undefined ? null : (
					<div className={styles.status} data-canvas-error="">
						<ErrorLine text={action.error} />
					</div>
				)}
			</div>
			{asking && props.wipe !== undefined ? (
				<ConfirmSheet
					act={t("clearAct")}
					data={{ "data-canvas-clear-confirm": "" }}
					danger
					onClose={() => setAsking(false)}
					onConfirm={(ctx) => props.wipe!.clear(ctx)}
					text={t("clearText")}
					title={t("clearTitle")}
				/>
			) : null}
		</section>
	);
}

/** Another's strokes in progress, in their own look, as their events draw them. */
function OthersStrokes({ other, onBoard }: { readonly other: Other; readonly onBoard: ReadonlySet<ItemId> }) {
	return (
		<g data-canvas-others-strokes={other.key}>
			{other.strokes.map(({ item, style, points }) => {
				if (onBoard.has(item)) return null;
				const at: string[] = [];
				for (let i = 0; i + 1 < points.length; i += 2) at.push(`${points[i]},${points[i + 1]}`);
				return (
					<polyline
						fill="none"
						key={item}
						points={at.join(" ")}
						stroke={`var(--canvas-${style.color})`}
						strokeLinecap="round"
						strokeLinejoin="round"
						strokeWidth={STROKE_WIDTH[style.stroke]}
					/>
				);
			})}
		</g>
	);
}

/** Another's cursor: a dot in their colour with their name beside it, where the camera shows it. */
function Cursor({ other, camera }: { readonly other: Other; readonly camera: Camera }) {
	const { t } = useMessages(messages);
	const [x, y] = other.cursor!;
	const left = (x - camera.x) * camera.zoom;
	const top = (y - camera.y) * camera.zoom;
	return (
		<div className={styles.cursor} data-canvas-cursor={other.key} style={{ left, top, color: other.color }}>
			<span className={styles.dot} />
			<span className={styles.name}>
				<span>{other.name || t("agent")}</span>
			</span>
		</div>
	);
}

/** The camera showing `region` whole and centred in a view `width` by `height` pixels (another's view, followed). */
function shownAs(region: Rect, width: number, height: number): Camera {
	const zoom = Math.min(
		ZOOM_MAX,
		Math.max(ZOOM_MIN, Math.min(width / Math.max(region.w, 1), height / Math.max(region.h, 1))),
	);
	return { x: region.x + region.w / 2 - width / 2 / zoom, y: region.y + region.h / 2 - height / 2 / zoom, zoom };
}

/** What of the board `element` shows through `camera`. */
function viewportOf(camera: Camera, element: HTMLElement | null): Rect {
	const box = element?.getBoundingClientRect();
	const clamp = (value: number) => Math.max(-REACH, Math.min(REACH, value));
	return {
		x: clamp(camera.x),
		y: clamp(camera.y),
		w: Math.min(2 * REACH, (box?.width ?? 0) / camera.zoom),
		h: Math.min(2 * REACH, (box?.height ?? 0) / camera.zoom),
	};
}

/**
 * The board's dot grid for `camera`: a dot every 24 board units (doubled while that is under 12 px apart), placed so
 * it moves with the board.
 */
function gridOf(camera: Camera): CSSProperties {
	let step = 24 * camera.zoom;
	while (step < 12) step *= 2;
	const offset = (board: number) => `${((((-board * camera.zoom) % step) + step) % step) - step / 2}px`;
	return {
		["--canvas-grid-size" as string]: `${step}px`,
		["--canvas-grid-x" as string]: offset(camera.x),
		["--canvas-grid-y" as string]: offset(camera.y),
	} as CSSProperties;
}

/** Whether Space is held (outside a field): the board pans under any tool while it is. */
function useSpaceHeld(): boolean {
	const [held, setHeld] = useState(false);
	useLayoutEffect(() => {
		const typing = (event: KeyboardEvent) =>
			event.target instanceof HTMLElement &&
			(event.target.isContentEditable || /^(INPUT|TEXTAREA)$/.test(event.target.tagName));
		const down = (event: KeyboardEvent) => {
			if (event.code !== "Space" || typing(event)) return;
			event.preventDefault();
			setHeld(true);
		};
		const up = (event: KeyboardEvent) => {
			if (event.code === "Space") setHeld(false);
		};
		const blur = () => setHeld(false);
		window.addEventListener("keydown", down);
		window.addEventListener("keyup", up);
		window.addEventListener("blur", blur);
		return () => {
			window.removeEventListener("keydown", down);
			window.removeEventListener("keyup", up);
			window.removeEventListener("blur", blur);
		};
	}, []);
	return held;
}

/**
 * The view's camera: the stored one, or, while none is stored, the one fitting the board's items in the view's box,
 * taken once as the view first has its size (never again as items come and go: a stroke drawn stays put); a change is
 * stored.
 */
function useCameraOf(
	stored: Camera | null,
	setStored: (next: Camera | null) => void,
	rows: readonly Item[],
	element: { readonly current: HTMLElement | null },
): [Camera, (next: (camera: Camera) => Camera) => void] {
	const [first, setFirst] = useState<Camera>({ x: 0, y: 0, zoom: 1 });
	const decided = useRef(false);
	useLayoutEffect(() => {
		if (stored !== null || decided.current) return;
		const box = element.current?.getBoundingClientRect();
		if (box === undefined || box.width === 0) return;
		decided.current = true;
		if (rows.length > 0) setFirst(fitted(boundsOf(rows), box.width, box.height));
	}, [stored, rows, element]);
	const camera = stored ?? first;
	const latest = useRef(camera);
	useLayoutEffect(() => {
		latest.current = camera;
	}, [camera]);
	const set = useCallback(
		(next: (camera: Camera) => Camera) => {
			const value = next(latest.current);
			latest.current = value;
			setStored(value);
		},
		[setStored],
	);
	return [camera, set];
}

/** A new text being written: where, its size and words, its colour, and the id its row will have. */
type Writing = Editing & { readonly item: Item | undefined; readonly color: ItemStyle["color"]; readonly id: ItemId };

/** Whether `item` is a text (one written shows as typed, not faded as a shape being drawn is). */
function isText(item: NewItem): boolean {
	return item.body.kind === "text";
}

/** The text item `editing` makes of `written`: at its place, in its size and colour (its id the caller's). */
function typedItem(editing: Writing, written: Written): NewItem {
	const made = newItemOf({
		kind: "text",
		x: editing.at[0],
		y: editing.at[1],
		text: written.text,
		size: editing.size,
		color: editing.color,
	});
	return { ...made, w: written.w, h: written.h };
}

/** The centre of `element` in its own pixels (the view's centre, for the camera's zoom keys and buttons). */
function centreOf(element: HTMLElement | null): readonly [number, number] {
	const box = element?.getBoundingClientRect();
	return [(box?.width ?? 0) / 2, (box?.height ?? 0) / 2];
}

/** `rows` with the items still on their way (added, their rows not there yet) above them. */
function withAdding(rows: readonly Item[], adding: readonly NewItem[]): readonly Item[] {
	if (adding.length === 0) return rows;
	const there = new Set(rows.map(({ id }) => id));
	const top = rows.at(-1)?.z ?? 0;
	const waiting = adding
		.filter((item) => !there.has(item.id))
		.map((item, i): Item => ({ ...item, z: top + 1 + i, author: { kind: "server" } }));
	return waiting.length === 0 ? rows : [...rows, ...waiting];
}

/** `stacks` with the last entry of `from` moved onto `to` (an undo, a redo). */
function moved(stacks: { done: UndoEntry[]; undone: UndoEntry[] }, from: "done" | "undone", to: "done" | "undone") {
	const entry = stacks[from].at(-1);
	if (entry === undefined) return stacks;
	return { ...stacks, [from]: stacks[from].slice(0, -1), [to]: [...stacks[to], entry] } as typeof stacks;
}

/** What undo and redo call on the board's Draw, for one call's context: in calls of `ITEMS_PER_CALL` items at most. */
function undoerOf(draw: Draw) {
	return (ctx: Parameters<Draw["add"]>[1]): Undoer => ({
		add: (items) => inChunks(items, (part) => draw.add({ items: [...part] }, ctx)),
		erase: (ids) => inChunks(ids, (part) => draw.erase({ items: [...part] }, ctx)),
		restore: (ids) => inChunks(ids, (part) => draw.restore({ items: [...part] }, ctx)),
		change: (changes) => inChunks(changes, (part) => draw.change({ changes: [...part] }, ctx)),
	});
}

/** Runs `call` over `all` in parts of `ITEMS_PER_CALL`, one after another; answers the ids every part applied to. */
async function inChunks<T>(
	all: readonly T[],
	call: (part: readonly T[]) => Promise<readonly ItemId[]>,
): Promise<readonly ItemId[]> {
	const applied: ItemId[] = [];
	for (let at = 0; at < all.length; at += ITEMS_PER_CALL)
		applied.push(...(await call(all.slice(at, at + ITEMS_PER_CALL))));
	return applied;
}
