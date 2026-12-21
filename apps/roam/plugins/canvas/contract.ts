// The board kind (`pi.canvas.board`, `@earendil-works/pi-roam/v1/canvas`): a shared board people and agents sketch on
// together. Its items (pencil strokes, shapes, lines and arrows, text) are rows, each with a box, a rotation and a
// style; who has the board open is Chord's presence (one `BoardViewer` per open tab); what moves (cursors, items being
// drawn) travels as events, never stored. What a person's view shows goes with their note to the main agent of the
// session the board lives in, as their input (`send`). Data only: every facet imports it.

import {
	arr,
	type Brand,
	bool,
	Caller,
	EpochMs,
	editor,
	type IdOf,
	int,
	listOf,
	lit,
	method,
	nul,
	num,
	obj,
	oneOf,
	opt,
	participant,
	Server,
	type Static,
	str,
	union,
	viewer,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { canvasPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations`).
export { messages } from "./messages.ts";

/**
 * The most items a board holds: an add past it is refused. The view loads a board whole (one list), so the bound is
 * what keeps a board's list and its page small enough to draw.
 */
export const ITEMS_MAX = 5_000;

/**
 * The most pencil points a board holds, over all its strokes: without it a full board of long strokes would be tens
 * of megabytes in its list.
 */
export const POINTS_MAX = 200_000;

/** The most points one pencil stroke holds: the view cuts a longer one into several strokes as it is drawn. */
export const STROKE_POINTS_MAX = 2_000;

/** The longest text an item holds, in characters. */
export const TEXT_MAX = 2_000;

/**
 * The most characters a board's texts hold together: far above any board people write (5,000 sticky notes of 50
 * characters are 250,000), and a stop before a pasted or generated flood fills the board's list, the agent's picture
 * and its context.
 */
export const TEXT_TOTAL_MAX = 500_000;

/** The most items one call names (an add, a move, an erase, a send's selection). */
export const ITEMS_PER_CALL = 500;

/** The longest note a send carries, in characters. */
export const NOTE_MAX = 4_000;

/** How far from the origin a board's coordinates go, either way: a board has no edge people meet. */
export const REACH = 1_000_000;

/**
 * The most snapshots a board keeps: a snapshot past it is refused until one is removed (no oldest dropped behind the
 * keeper's back). Small, so the board's list of them is read whole.
 */
export const SNAPSHOTS_MAX = 50;

/**
 * The most bytes a board's snapshots take together (their items as JSON, 50 MiB): an ordinary board's snapshot is a
 * few hundred kilobytes at most, so this only stops copies of full boards from filling the store.
 */
export const SNAPSHOT_BYTES_MAX = 50 * 1024 * 1024;

/** The longest name a snapshot takes, in characters. */
export const SNAPSHOT_NAME_MAX = 200;

/** A coordinate on the board, in board units: x grows to the right, y down. */
export const Coordinate = num({ min: -REACH, max: REACH });

/** A width or a height on the board, in board units. */
export const Extent = num({ min: 0, max: 2 * REACH });

/** A rotation in radians, clockwise about the box's centre. */
export const Rotation = num({ min: -2 * Math.PI, max: 2 * Math.PI });

/** A position inside an item's box, from 0 (its left or top) to 1 (its right or bottom): scaled with the box. */
export const Unit = num({ min: 0, max: 1 });

/**
 * The colours an item takes, by name: the view draws each name in the reader's theme, so a stroke stays readable in
 * light and dark.
 */
export const Palette = oneOf("ink", "gray", "red", "orange", "yellow", "green", "blue", "violet");

/** How thick an item's lines are. */
export const StrokeWidth = oneOf("thin", "medium", "thick");

/** How a closed shape is filled: not at all, with a light tint of its colour, or with its colour. */
export const Fill = oneOf("none", "tint", "solid");

/** An item's look: its colour, its lines' thickness and its fill. */
export const ItemStyle = obj({ color: Palette, stroke: StrokeWidth, fill: Fill });

/** An item's look (see `ItemStyle`). */
export type ItemStyle = Static<typeof ItemStyle>;

/** A change of look: only the fields given change. */
export const StylePatch = obj({ color: opt(Palette), stroke: opt(StrokeWidth), fill: opt(Fill) });

/** A change of look (see `StylePatch`). */
export type StylePatch = Static<typeof StylePatch>;

/** Which ends of a line carry an arrowhead. */
export const Arrowheads = oneOf("none", "end", "both");

/**
 * What an item is, in its box:
 * - `pencil`: a stroke through `points` (`[x0, y0, x1, y1, …]`, 2 to `STROKE_POINTS_MAX` points, each in `Unit`s of
 *   the box);
 * - `rect`, `ellipse`: the shape filling the box;
 * - `line`: from (`x1`, `y1`) to (`x2`, `y2`) in `Unit`s of the box, with `arrow`'s arrowheads;
 * - `text`: `text` at `size` board units high, wrapped at the box's width.
 */
export const ItemBody = union([
	obj({ kind: lit("pencil"), points: arr(Unit, { min: 4, max: 2 * STROKE_POINTS_MAX }) }),
	obj({ kind: lit("rect") }),
	obj({ kind: lit("ellipse") }),
	obj({ kind: lit("line"), x1: Unit, y1: Unit, x2: Unit, y2: Unit, arrow: Arrowheads }),
	obj({ kind: lit("text"), text: str({ min: 1, max: TEXT_MAX }), size: num({ min: 4, max: 400 }) }),
]);

/** What an item is (see `ItemBody`). */
export type ItemBody = Static<typeof ItemBody>;

/** An item's own id: the caller mints it (`uuidv7()`), so a retried add is taken once. */
export type ItemId = Brand<string, "pi.canvas.item">;
export const ItemId = str<ItemId>({ min: 1, max: 64 });

/** Where an item is: its box, rotated by `rotation` about its centre. */
const Box = { x: Coordinate, y: Coordinate, w: Extent, h: Extent, rotation: Rotation };

/** An item as a caller adds it: its id, its box, its look and what it is. */
export const NewItem = obj({ id: ItemId, ...Box, style: ItemStyle, body: ItemBody });

/** An item as a caller adds it (see `NewItem`). */
export type NewItem = Static<typeof NewItem>;

/**
 * An item on the board: as added, with its place in the board's stacking order (`z`, higher drawn above) and who added
 * it, as their admission said.
 */
export const Item = obj({ id: ItemId, z: int(), author: Caller, ...Box, style: ItemStyle, body: ItemBody });

/** An item on the board (see `Item`). */
export type Item = Static<typeof Item>;

/** An item's new box: a move, a resize or a rotation. */
export const Placement = obj({ item: ItemId, ...Box });

/** An item's new box (see `Placement`). */
export type Placement = Static<typeof Placement>;

/**
 * A change of one item: its id, and only what changes (its box's fields, its look's, a text's words); what it leaves
 * out stays as the item has it when the change commits.
 */
export const ItemChange = obj({
	item: ItemId,
	x: opt(Coordinate),
	y: opt(Coordinate),
	w: opt(Extent),
	h: opt(Extent),
	rotation: opt(Rotation),
	color: opt(Palette),
	stroke: opt(StrokeWidth),
	fill: opt(Fill),
	text: opt(str({ min: 1, max: TEXT_MAX })),
});

/** A change of one item (see `ItemChange`). */
export type ItemChange = Static<typeof ItemChange>;

/** A point on the board. */
export const Point = obj({ x: Coordinate, y: Coordinate });

/** A point on the board (see `Point`). */
export type Point = Static<typeof Point>;

/** A rectangle on the board, unrotated: a viewport, a region. */
export const Rect = obj({ x: Coordinate, y: Coordinate, w: Extent, h: Extent });

/** A rectangle on the board (see `Rect`). */
export type Rect = Static<typeof Rect>;

/**
 * What a drawer shows the others while they work, as it happens (`sketch`), never stored:
 * - `stroke`: points added to pencil stroke `item` since the last (board coordinates: its box isn't known until it
 *   ends), the first of them starting it;
 * - `shape`: shape, line or text `item` as it stands now (small: sent whole each time);
 * - `end`: `item` is done (its row follows); `cancel`: it is dropped;
 * - `transform`: items being moved, resized or rotated, where they are now (their rows follow on release).
 */
const SKETCHES = {
	stroke: {
		kind: lit("stroke"),
		item: ItemId,
		style: ItemStyle,
		points: arr(Coordinate, { max: 2 * STROKE_POINTS_MAX }),
	},
	shape: { kind: lit("shape"), item: NewItem },
	end: { kind: lit("end"), item: ItemId },
	cancel: { kind: lit("cancel"), item: ItemId },
	transform: { kind: lit("transform"), placements: arr(Placement, { min: 1, max: ITEMS_PER_CALL }) },
};

/** What a drawer shows the others while they work (see `SKETCHES`). */
export const Sketch = union([
	obj(SKETCHES.stroke),
	obj(SKETCHES.shape),
	obj(SKETCHES.end),
	obj(SKETCHES.cancel),
	obj(SKETCHES.transform),
]);

/** What a drawer shows the others while they work (see `Sketch`). */
export type Sketch = Static<typeof Sketch>;

/**
 * What everyone holding the board sees move (`motion`): a caller's cursor, or what a drawer sketches, each with who
 * (`who`, stamped by the server from the call, never taken from it).
 */
export const Motion = union([
	obj({ kind: lit("cursor"), who: Caller, x: Coordinate, y: Coordinate }),
	obj({ ...SKETCHES.stroke, who: Caller }),
	obj({ ...SKETCHES.shape, who: Caller }),
	obj({ ...SKETCHES.end, who: Caller }),
	obj({ ...SKETCHES.cancel, who: Caller }),
	obj({ ...SKETCHES.transform, who: Caller }),
]);

/** What everyone holding the board sees move (see `Motion`). */
export type Motion = Static<typeof Motion>;

/** A snapshot's own id: the server's (`uuidv7()`), so a board's snapshots sort by when they were taken. */
export type SnapshotId = Brand<string, "pi.canvas.snapshot">;
export const SnapshotId = str<SnapshotId>({ min: 1, max: 64 });

/** A snapshot's name: what it was kept for ("Before the review"). */
export const SnapshotName = str({ min: 1, max: SNAPSHOT_NAME_MAX });

/** A snapshot as the board lists it: its id, its name, when and by whom it was taken, and how many items it holds. */
export const Snapshot = obj({ snapshot: SnapshotId, name: str(), takenAt: EpochMs, by: Caller, items: int() });

/** A snapshot as the board lists it (see `Snapshot`). */
export type Snapshot = Static<typeof Snapshot>;

/** A snapshot read whole: as listed, with its items as they were when it was taken, by `z`. */
export const SnapshotRead = obj({
	snapshot: SnapshotId,
	name: str(),
	takenAt: EpochMs,
	by: Caller,
	items: arr(Item),
});

/** A snapshot read whole (see `SnapshotRead`). */
export type SnapshotRead = Static<typeof SnapshotRead>;

/** One open view of a board: an id its page mints each time a view of the board mounts. */
export type TabId = Brand<string, "pi.canvas.tab">;
export const TabId = str<TabId>({ min: 1, max: 64, pattern: "^[A-Za-z0-9_-]+$" });

/**
 * One open view of a board as `here` lists it, from its first `look` on: the view, who has it open (a person's `name`
 * as signed in, `""` for an agent), what of the board it shows, its last cursor (`null`: none known, the view draws it
 * at its viewport's centre), and since when.
 */
export const Viewer = obj({
	tab: TabId,
	by: Caller,
	name: str(),
	viewport: Rect,
	cursor: union([Point, nul()]),
	since: EpochMs,
});

/** One open view of a board (see `Viewer`). */
export type Viewer = Static<typeof Viewer>;

/** What a person sends the agent: the items they selected, or a region of the board. */
export const Selection = union([
	obj({ kind: lit("items"), items: arr(ItemId, { min: 1, max: ITEMS_PER_CALL }) }),
	obj({ kind: lit("region"), region: Rect }),
]);

/** What a person sends the agent (see `Selection`). */
export type Selection = Static<typeof Selection>;

/**
 * What a person sends to the agent of the session the board lives in: their selection, an optional note, and an id
 * the page chose (a retried send with the same id is placed once).
 */
export const SendArgs = obj({
	selection: Selection,
	note: opt(str({ min: 1, max: NOTE_MAX })),
	// The server places it as `<board>:<id>`, within the 200 characters an input's request id may have.
	requestId: str({ min: 1, max: 160 }),
});

/** What a person sends (see `SendArgs`). */
export type SendArgs = Static<typeof SendArgs>;

/**
 * A person's selection on a board (`send`), as the transcript draws it: the board, its name then, the selection (only
 * the items still on the board) and the note (`null`: none). Placed as an input by the person who sent it (the harness
 * keeps the author beside it); the main agent reads it as their message. A changed shape is a new entry kind.
 */
export type CanvasSendData = {
	readonly board: BoardId;
	readonly name: string;
	// Mutable: an entry's data is a `JsonValue`, whose arrays are.
	readonly selection:
		| { readonly kind: "items"; readonly items: ItemId[] }
		| { readonly kind: "region"; readonly region: Rect };
	readonly note: string | null;
};

/** The board kind's one view (`pi.canvas.board`): the token other plugins name it by ("Opens with", `Recommended`). */
export const BoardView = canvasPlugin.view("board");

/** A person's selection in a session's transcript (see `CanvasSendData`). */
export const CanvasSend = canvasPlugin.entry<CanvasSendData>("send");

/**
 * A board (version 1; `BoardKind` below is the current version). Read looks: the items (`items`, the whole board), who
 * has it open (`here`), what moves (`motion`), one's own cursor shown to the others (`point`), and a selection sent to
 * the agent of the session the board lives in (`send`, by the calling person). Draw includes Read and changes the
 * board: `add`, then `transform`, `restyle`, `retext`, `reorder` and `erase` (anyone's items: a shared sketch), each
 * changing only what it names on the rows as stored and answering what it applied; and `sketch`, showing the others
 * what one draws or drags as it happens. Wipe, people's and Admin's, clears the board (`clear`). Snapshots are kept
 * copies of the board at a moment people want to remember, read only: Read lists them and reads one whole; Snapshot,
 * Admin's, takes and removes them. Nothing restores one onto the board.
 */
const BoardKindV1 = canvasPlugin.thing("board", {
	version: 1,
	make: { atLeast: editor },
	state: {
		/** Every item on the board, by `z` (the lowest first): read whole, as the view draws it. */
		items: listOf(Item),
		/** Who has the board open now where the caller sees it, one row per open view. */
		here: arr(Viewer),
		/** The board's snapshots, the oldest first: read whole (`SNAPSHOTS_MAX` bounds them). */
		snapshots: listOf(Snapshot),
	},
	events: { motion: Motion },
	methods: {
		/** Shows the caller's cursor at a point to everyone holding the board. */
		point: method(Point),
		/** Shows everyone holding the board what the caller draws or drags, as it happens. */
		sketch: method(Sketch),
		/** Adds items, drawn now by the caller; answers the ids taken (an id already on the board is taken as it is). */
		add: method(obj({ items: arr(NewItem, { min: 1, max: ITEMS_PER_CALL }) }), arr(ItemId)),
		/** Moves, resizes or rotates items; answers those applied (an erased one is skipped). */
		transform: method(obj({ placements: arr(Placement, { min: 1, max: ITEMS_PER_CALL }) }), arr(ItemId)),
		/** Changes items' look, only the fields given; answers those applied. */
		restyle: method(obj({ items: arr(ItemId, { min: 1, max: ITEMS_PER_CALL }), style: StylePatch }), arr(ItemId)),
		/** Changes a text's words; answers whether it was there to change. Refused for an item that is no text. */
		retext: method(obj({ item: ItemId, text: str({ min: 1, max: TEXT_MAX }) }), bool()),
		/** Brings items to the front or sends them to the back, in the order given; answers those applied. */
		reorder: method(
			obj({ items: arr(ItemId, { min: 1, max: ITEMS_PER_CALL }), to: oneOf("front", "back") }),
			arr(ItemId),
		),
		/** Removes items, anyone's; answers those removed. */
		erase: method(obj({ items: arr(ItemId, { min: 1, max: ITEMS_PER_CALL }) }), arr(ItemId)),
		/** Removes every item of the board. */
		clear: method(),
		/** Snapshot `snapshot` whole, its items as they were when it was taken. Refused for one the board doesn't have. */
		readSnapshot: method(obj({ snapshot: SnapshotId }), SnapshotRead),
		/** Keeps a copy of the board as it is now under `name`; answers its id. Refused past `SNAPSHOTS_MAX`. */
		takeSnapshot: method(obj({ name: SnapshotName }), SnapshotId),
		/** Removes snapshot `snapshot` (nothing for one already gone). */
		removeSnapshot: method(obj({ snapshot: SnapshotId })),
		/** Delivers the calling person's selection to the main agent of the session the board lives in. */
		send: method(SendArgs, nul()),
	},
	ticks: {
		// Sending comes with looking: what a person may send is decided by the session's agent (`send` checks Send
		// there), so a reader who may not prompt that agent sends nothing.
		read: {
			label: messages.message("tickRead"),
			gives: ["items", "here", "motion", "point", "send", "snapshots", "readSnapshot"],
			atLeast: viewer,
		},
		// An editing tick gives the reading one (target §3): nobody draws on a board they can't see.
		draw: {
			label: messages.message("tickDraw"),
			gives: ["read", "add", "transform", "restyle", "retext", "reorder", "erase", "sketch"],
			atLeast: participant,
		},
		// Admin's (no `atLeast`), people's: clearing takes everyone's work at once, and an agent never does.
		wipe: { label: messages.message("tickWipe"), for: "people", gives: ["read", "clear"] },
		// Admin's (no `atLeast`): which moments of a board are kept is its admins' call.
		snapshot: { label: messages.message("tickSnapshot"), gives: ["read", "takeSnapshot", "removeSnapshot"] },
	},
	input: obj({}),
});

/**
 * Version 2 of the board kind: Read reads the board now (`readItems`: the items in `region`, past stacking position
 * `after`, the first `first` of them and how many more follow, filtered on the server so a page sends only itself) and
 * lists its snapshots now (`listSnapshots`), what an agent's tool reads without following the lists; Draw changes items
 * by what each change names (`change`: any of a box's fields, a look's, a text's words, all in one transaction, so a
 * field left out is never written back over someone's change). Version 1's holders are refused (`server.ts` accepts
 * none): no released Pi had it.
 */
const BoardKindV2 = BoardKindV1.evolve((e) =>
	e
		.addMethod(
			"readItems",
			obj({
				region: opt(Rect),
				after: opt(int()),
				first: opt(int({ min: 1, max: ITEMS_MAX })),
			}),
			obj({ items: arr(Item), more: int() }),
		)
		.addMethod("listSnapshots", obj({}), arr(Snapshot))
		.addMethod("change", obj({ changes: arr(ItemChange, { min: 1, max: ITEMS_PER_CALL }) }), arr(ItemId))
		.changeTick("read", {
			gives: ["items", "here", "motion", "point", "send", "snapshots", "readSnapshot", "readItems", "listSnapshots"],
		})
		.changeTick("draw", {
			gives: ["read", "add", "transform", "restyle", "retext", "reorder", "erase", "sketch", "change"],
		}),
);

/**
 * Version 3 of the board kind: Draw puts erased items back (`restore`): each exactly as it was before its erase (its
 * author, its place in the stacking order), and only while it is still gone, so two people undoing one erase restore it
 * once, and an item someone added again under its id stays theirs. A clear keeps nothing to restore. Version 2's
 * holders are refused: the page and the worker ship with the server.
 */
const BoardKindV3 = BoardKindV2.evolve((e) =>
	e
		.addMethod("restore", obj({ items: arr(ItemId, { min: 1, max: ITEMS_PER_CALL }) }), arr(ItemId))
		.changeTick("draw", {
			gives: ["read", "add", "transform", "restyle", "retext", "reorder", "erase", "sketch", "change", "restore"],
		}),
);

/** What a person sends the agent, version 4 on: what their view shows (`region`) and a note. */
export const SendArgsV4 = obj({
	region: Rect,
	note: opt(str({ min: 1, max: NOTE_MAX })),
	// The server places it as `<board>:<id>`, within the 200 characters an input's request id may have.
	requestId: str({ min: 1, max: 160 }),
});

/** What a person sends (see `SendArgsV4`). */
export type SendArgsV4 = Static<typeof SendArgsV4>;

/**
 * Version 4 of the board kind: what no page or tool calls goes. Snapshots (the Snapshot tick, `snapshots`,
 * `takeSnapshot`, `readSnapshot`, `removeSnapshot`, `listSnapshots`), the Draw methods `change` covers (`transform`,
 * `restyle`, `retext`, `reorder`), and the item selection of `send`: a person sends what their view shows, a region.
 * Version 3's holders are refused: the page and the worker ship with the server.
 */
export const BoardKind = BoardKindV3.evolve((e) =>
	e
		.removeTick("snapshot")
		.removeState("snapshots")
		.removeMethod("takeSnapshot")
		.removeMethod("readSnapshot")
		.removeMethod("removeSnapshot")
		.removeMethod("listSnapshots")
		.removeMethod("transform")
		.removeMethod("restyle")
		.removeMethod("retext")
		.removeMethod("reorder")
		.args("send", SendArgsV4)
		.changeTick("read", { gives: ["items", "here", "motion", "point", "send", "readItems"] })
		.changeTick("draw", { gives: ["read", "add", "erase", "sketch", "change", "restore"] }),
);

/** How many erased items a board keeps to restore: the oldest erased goes first past it. */
export const ERASED_MAX = 1_000;

/** A board's id: a thing of `BoardKind`. */
export type BoardId = IdOf<typeof BoardKind>;

/** A board's id's schema (see `BoardId`). */
export const BoardId = str<BoardId>();

/**
 * One open view of a board, on the server: each view of a board a page (or an agent's tool) shows holds one, with a tab
 * id of its own, while it is open; those holds are the board's `here` (Chord's presence: a closed tab or a dropped link
 * takes it out). It says what of the board it shows and where its cursor is (`look`, at most a few times a second: a
 * newcomer's snapshot; the live cursor is `BoardKind.point`), and says `leave` as it unmounts, before its hold's linger
 * ends. Admitted for a person or a session's agents who may look at the board where they see it.
 */
export const BoardViewer = canvasPlugin.remote("viewer", {
	version: 1,
	params: { workspace: WorkspaceId, board: BoardId, tab: TabId },
	hostAddress: () => Server(),
	admission: obj({}),
	methods: {
		/** What of the board the view shows, and its cursor (`null`: none, as on a phone between touches). */
		look: method(obj({ viewport: Rect, cursor: union([Point, nul()]) })),
		/** The view closed: it is listed no more. */
		leave: method(),
	},
});

/**
 * The words of a board's text items, live: each text item's words are a shared text of the board's own, keyed by the
 * item's id (`BoardTextView`), merged as people and agents type at once, each with their cursor. The item's row keeps
 * a copy of the words, written after each edit, for what draws and reads the board without the text open.
 */
export const BoardText = canvasPlugin.text("text");

/**
 * One text item's words as a page edits them (`BoardText`'s members for the item's key): held by the editor while it
 * is open. Admitted for a person or a session's agents who may look at the board where they see it; their edits only
 * with Draw.
 */
export const BoardTextView = canvasPlugin.remote("text-view", {
	version: 1,
	params: { workspace: WorkspaceId, board: BoardId, item: ItemId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { ...BoardText.state },
	methods: { ...BoardText.methods },
	events: { ...BoardText.events },
});
