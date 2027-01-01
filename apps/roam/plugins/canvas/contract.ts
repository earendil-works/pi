// The board kind (`pi.canvas.board`, `@earendil-works/pi-roam/v1/canvas`): a shared board people and agents sketch on
// together. Its items (pencil strokes, shapes, lines and arrows, text) are rows, each with a box, a rotation and a
// style; who has the board open is Chord's presence (one `BoardViewer` per open tab); what moves (cursors, items being
// drawn) travels as events, never stored. What a person's view shows goes with their note to the main agent of the
// session the board lives in, as their input (`send`). And the board tools (`pi.canvas.tools`): which of the tools over
// boards a place's agents get. Data only: every facet imports it.

import {
	arr,
	type Brand,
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
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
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

/** The most items one call names (an add, a change, an erase, a restore). */
export const ITEMS_PER_CALL = 500;

/** The longest note a send carries, in characters. */
export const NOTE_MAX = 4_000;

/** How far from the origin a board's coordinates go, either way: a board has no edge people meet. */
export const REACH = 1_000_000;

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

/**
 * What a person sends to the agent of the session the board lives in: what their view shows (`region`), an optional
 * note, and an id the page chose (a retried send with the same id is placed once).
 */
export const SendArgs = obj({
	region: Rect,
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

/** Every item on the board, by `z` (the lowest first): read whole, as the view draws it. */
export const BoardItems = listOf(Item);

const batch = { min: 1, max: ITEMS_PER_CALL };

/** Methods for reading and changing the board's items, independent of its open views. */
export const BOARD_ITEM_METHODS = {
	/** The items in `region` past stacking position `after`, the first `first` of them, and how many more follow. */
	readItems: method(
		obj({ region: opt(Rect), after: opt(int()), first: opt(int({ min: 1, max: ITEMS_MAX })) }),
		obj({ items: arr(Item), more: int() }),
	),
	/** Adds items, drawn now by the caller; answers the ids taken (an id already on the board is taken as it is). */
	add: method(obj({ items: arr(NewItem, batch) }), arr(ItemId)),
	/** Changes items by what each change names, in one transaction; answers those applied. */
	change: method(obj({ changes: arr(ItemChange, batch) }), arr(ItemId)),
	/** Removes items, anyone's; answers those removed. */
	erase: method(obj({ items: arr(ItemId, batch) }), arr(ItemId)),
	/** Puts erased items back as they were before their erase, those still gone; answers those restored. */
	restore: method(obj({ items: arr(ItemId, batch) }), arr(ItemId)),
	/** Removes every item of the board. */
	clear: method(),
} as const;

/**
 * A board. Read looks: the items (`items`, the whole board), who has it open (`here`), what moves (`motion`), one's own
 * cursor shown to the others (`point`), the board read now (`readItems`: the items in `region`, past stacking position
 * `after`, the first `first` of them and how many more follow, filtered on the server so a page sends only itself, what
 * an agent's tool reads without following the list), and what the caller's view shows sent to the agent of the session
 * the board lives in (`send`, by the calling person). Draw includes Read and changes the board: `add`, `change` (any of
 * a box's fields, a look's, a text's words, all in one transaction, so a field left out is never written back over
 * someone's change) and `erase` (anyone's items: a shared sketch), each changing only what it names on the rows as
 * stored and answering what it applied; `restore`, putting erased items back, each exactly as it was before its erase
 * (its author, its place in the stacking order) and only while it is still gone, so two people undoing one erase
 * restore it once, and an item someone added again under its id stays theirs; and `sketch`, showing the others what one
 * draws or drags as it happens. Wipe, people's and Admin's, clears the board (`clear`; a clear keeps nothing to
 * restore).
 */
export const BoardKind = canvasPlugin.thing("board", {
	version: 1,
	make: { atLeast: editor },
	state: {
		items: BoardItems,
		/** Who has the board open now where the caller sees it, one row per open view. */
		here: arr(Viewer),
	},
	events: { motion: Motion },
	methods: {
		/** Shows the caller's cursor at a point to everyone holding the board. */
		point: method(Point),
		/** Shows everyone holding the board what the caller draws or drags, as it happens. */
		sketch: method(Sketch),
		add: BOARD_ITEM_METHODS.add,
		erase: BOARD_ITEM_METHODS.erase,
		clear: BOARD_ITEM_METHODS.clear,
		/** Delivers the calling person's view of the board to the main agent of the session the board lives in. */
		send: method(SendArgs, nul()),
		readItems: BOARD_ITEM_METHODS.readItems,
		change: BOARD_ITEM_METHODS.change,
		restore: BOARD_ITEM_METHODS.restore,
	},
	ticks: {
		// Sending comes with looking: what a person may send is decided by the session's agent (`send` checks Send
		// there), so a reader who may not prompt that agent sends nothing.
		read: {
			label: messages.message("tickRead"),
			gives: ["items", "here", "motion", "point", "send", "readItems"],
			atLeast: viewer,
		},
		// An editing tick gives the reading one (target §3): nobody draws on a board they can't see.
		draw: {
			label: messages.message("tickDraw"),
			gives: ["read", "add", "erase", "sketch", "change", "restore"],
			atLeast: participant,
		},
		// Admin's (no `atLeast`), people's: clearing takes everyone's work at once, and an agent never does.
		wipe: { label: messages.message("tickWipe"), for: "people", gives: ["read", "clear"] },
	},
	input: obj({}),
});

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

/** The board tools' switches, in the order Settings shows them: each the last part of its tool's name. */
export const BOARD_SWITCHES = ["view", "read", "draw", "change", "erase", "make"] as const;

/**
 * The board tools (`pi.canvas.tools`): one switch per tool, seeded in Pi with every tool on; Use gives the agents those
 * switched on (`toolSwitches`). What the agents may do with a board stays the board's: its Look and Draw.
 */
export const BoardToolsKind = canvasPlugin.thing("tools", toolSwitches(BOARD_SWITCHES, "Board tools"));

/** A board tools thing's id. */
export type BoardToolsId = IdOf<typeof BoardToolsKind>;
