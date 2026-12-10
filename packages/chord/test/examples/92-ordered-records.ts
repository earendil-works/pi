// Ordered sources over cached records (ERNDL-1381): a sidebar is one sorted array of references to a cache's records,
// spliced in place after each commit, and Chord's list windows read it. `self.ordered(attach, { project })` hands Chord
// the array; `project` makes the member's row of a record (its order fields computed from the record and the person's
// pins), and a window calls it only for the records it shows. A pin is a mark: it changes a record's row, so the view
// tells it as ascending splices of that record (in at its new place, out behind), in the commit's batch. Readers are
// unchanged: `self.list`, `more`, `moreAfter`. It prints the sidebar after each step and what Chord projected for it:
// the first page 3, a record moving into the window 1, a pin 1, a rename behind the window 0, a `more` 3.
// Run from packages/chord:
//   node --conditions=source --experimental-strip-types test/examples/92-ordered-records.ts
import { InMemoryTelemetryContext } from "@earendil-works/pi-telemetry";
import { BACKGROUND_CONTEXT as context, withTelemetry } from "../../src/context/index.ts";
import { byEq, int, listOf, local, method, obj, ordered, type Static, str } from "../../src/contracts/index.ts";
import { createHost, defineFacet, type OrderedValueObserver, type OrderedValueOp } from "../../src/host/index.ts";
import { openNodeSqliteDatabase } from "../../src/sqlite/node.ts";
import { defineTable, openStore, sqliteBackend } from "../../src/store/index.ts";

// 1. Two tables: sessions in a workspace, and the sessions a person pinned.
const Sessions = defineTable("sessions", {
	version: 1,
	columns: { id: str(), workspace: str(), title: str(), activity: int() },
	key: ["id"],
	indexes: { by_workspace: ["workspace"] },
});
const Pins = defineTable("pins", {
	version: 1,
	columns: { person: str(), session: str() },
	key: ["person", "session"],
	indexes: { by_person: ["person"] },
});
type Session = { readonly id: string; readonly workspace: string; readonly title: string; readonly activity: number };

// 2. The member's rows: pinned first (`rank` 0), then newest (`age`, the activity negated), the id last.
const SidebarRow = obj({ id: str(), title: str(), rank: int(), age: int() });
type SidebarRow = Static<typeof SidebarRow>;
const SidebarRows = ordered(SidebarRow, { key: ["id"], order: ["rank", "age"] });

const Workspace = local("example.workspace", {
	version: 1,
	params: {},
	members: {
		open: method(obj({ id: str(), workspace: str(), title: str(), activity: int() })),
		pin: method(obj({ person: str(), session: str() })),
	},
});
const Sidebar = local("example.sidebar", {
	version: 1,
	params: { workspace: str(), person: str() },
	members: { rows: SidebarRows },
});
const Screen = local("example.sidebar-screen", {
	version: 1,
	params: { workspace: str(), person: str(), view: str() },
	members: { list: listOf(SidebarRow), more: method() },
});

/**
 * 3. One person's sidebar of one workspace: the cache's records of its sessions (references, no copy), kept in the
 * order of their rows. A change of a session, or of the person's pin, takes its record out and puts it back at its
 * place, in the array itself, and tells the observers the splices (a source with `project` applies every call at
 * once, so its array may be spliced in place).
 */
class View {
	readonly workspace: string;
	readonly records: Session[];
	readonly observers = new Set<OrderedValueObserver<Session>>();
	readonly #pinned: (session: string) => boolean;

	/** Called when its last observer left: its store lets go of it. */
	closed: () => void = () => {};

	constructor(workspace: string, records: Iterable<Session>, pinned: (session: string) => boolean) {
		this.workspace = workspace;
		this.#pinned = pinned;
		this.records = [...records].sort((a, b) => SidebarRows.compare(this.rowOf(a), this.rowOf(b)));
	}

	/** `observer` reads it no more; with the last it is closed. */
	detach(observer: OrderedValueObserver<Session>): void {
		this.observers.delete(observer);
		if (this.observers.size === 0) this.closed();
	}

	/** A record's row: what Chord's windows show, computed from the record and the person's pins. */
	readonly rowOf = (record: Session): SidebarRow => ({
		id: record.id,
		title: record.title,
		rank: this.#pinned(record.id) ? 0 : 1,
		age: -record.activity,
	});

	/**
	 * Session `id`'s record became `record` (`undefined`: gone), or its pin changed: out of its place, in at its new one,
	 * told as ascending splices (the cheap path: a record moving up is put in first, then taken out behind).
	 */
	moved(id: string, record: Session | undefined): void {
		// Its place by its id: its row before the change is no longer what `rowOf` gives (a real view keeps it).
		const from = this.records.findIndex((each) => each.id === id);
		if (from !== -1) this.records.splice(from, 1);
		const ops: OrderedValueOp<Session>[] = [];
		if (record === undefined) {
			if (from !== -1) ops.push(["p", [], from, 1, []]);
		} else {
			const to = this.#placeOf(record);
			this.records.splice(to, 0, record);
			if (from === -1) ops.push(["p", [], to, 0, [record]]);
			else if (to <= from) ops.push(["p", [], to, 0, [record]], ["p", [], from + 1, 1, []]);
			else ops.push(["p", [], from, 1, []], ["p", [], to, 0, [record]]);
		}
		// Spliced in place: a source with `project` applies every call at once.
		for (const observer of this.observers) {
			observer.advance({ kind: "value", value: this.records, ops, retired: false }, context);
		}
	}

	/** Where `record` goes among the records: after every one whose row sorts before its row (a binary search). */
	#placeOf(record: Session): number {
		const row = this.rowOf(record);
		let low = 0;
		let high = this.records.length;
		while (low < high) {
			const middle = (low + high) >>> 1;
			if (SidebarRows.compare(this.rowOf(this.records[middle]!), row) < 0) low = middle + 1;
			else high = middle;
		}
		return low;
	}
}

/** A view's key among the store's open views: its workspace and person. */
const viewKey = (workspace: string, person: string) => `${workspace} ${person}`;

const plugin = defineFacet((h) => {
	/** Opens a person's view of a workspace (one while observed): set by the store's factory, which owns the caches. */
	let openView: ((workspace: string, person: string) => View) | undefined;
	h.serve(Workspace, (_, self) => {
		const tables = { sessions: self.table(Sessions), pins: self.table(Pins) };
		/** The store's open views, by workspace and person: what its cache feeds tell after each commit. */
		const views = new Map<string, View>();
		const sessions = self.cache(tables.sessions, { indexes: { inWorkspace: byEq("workspace") } });
		const pins = self.cache(tables.pins, {});
		// 4. After each commit, inside its batch: every view a changed row reaches moves that row's record.
		sessions.subscribe((changes) => {
			for (const { before, after } of changes) {
				const id = (after ?? before)!.id;
				for (const view of views.values()) {
					const here = after?.workspace === view.workspace ? after : undefined;
					if (here !== undefined || before?.workspace === view.workspace) view.moved(id, here);
				}
			}
		});
		pins.subscribe((changes) => {
			for (const { before, after } of changes) {
				const { person, session } = (after ?? before)!;
				const record = sessions.get({ id: session });
				const view = record === undefined ? undefined : views.get(viewKey(record.workspace, person));
				view?.moved(session, record);
			}
		});
		openView = (workspace, person) => {
			const key = viewKey(workspace, person);
			let view = views.get(key);
			if (view === undefined) {
				const pinned = (session: string) => pins.get({ person, session }) !== undefined;
				view = new View(workspace, sessions.index("inWorkspace").get(workspace).values(), pinned);
				views.set(key, view);
				// Closed with its last observer: a view nobody reads is neither kept nor told commits.
				view.closed = () => views.delete(key);
			}
			return view;
		};
		return {
			open: async (session, ctx) => {
				await self.tx(async (tx) => tx.put(tables.sessions, session), ctx);
				return null;
			},
			pin: async (pin, ctx) => {
				await self.tx(async (tx) => tx.put(tables.pins, pin), ctx);
				return null;
			},
		};
	});
	// 5. The sidebar's ordered member: the view's records, projected at each window's edge.
	h.serve(Sidebar, ({ workspace, person }, self) => {
		self.get(Workspace, {});
		// The view of the attachment: its windows project through it (Chord projects only while one is attached).
		let view: View | undefined;
		return {
			rows: self.ordered(
				async (observer) => {
					const opened = openView!(workspace, person);
					view = opened;
					opened.observers.add(observer);
					return {
						value: opened.records,
						detach: () => {
							opened.detach(observer);
							// This attachment's view goes with it (a later attachment's stays: detaches may cross).
							if (view === opened) view = undefined;
						},
					};
				},
				{ project: (record: Session) => view!.rowOf(record) },
			),
		};
	});
	h.serve(Screen, ({ workspace, person }, self) => {
		const list = self.list("sidebar", self.get(Sidebar, { workspace, person }).rows, { first: 3 });
		return { list: list.value, more: (ctx) => list.more(ctx) };
	});
});

const telemetry = new InMemoryTelemetryContext();
const counting = withTelemetry(await telemetry.startSpan({ name: "example" }, (span) => span), context);
const projected = () =>
	telemetry
		.getMetrics()
		.filter((metric) => metric.name === "chord.ordered.projected")
		.reduce((sum, { value }) => sum + value, 0);
const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(":memory:")), context);
const host = createHost({ store, telemetry, onError: console.error });
await host.load([{ name: "example", facet: plugin }], counting);
const workspace = await host.get(Workspace, {}, counting);
for (let at = 0; at < 10; at++) {
	await workspace.open({ id: `s${at}`, workspace: "team", title: `Session ${at}`, activity: at }, counting);
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const screen = await host.get(Screen, { workspace: "team", person: "leo", view: "v" }, counting);
(await screen.list.watch(counting)).start(async () => {});
await settle();
const titles = () => screen.list.value.rows.map((row) => row.title).join(", ");
console.log(`1. Leo's sidebar: ${titles()} (more after: ${screen.list.value.moreAfter}); projected ${projected()}`);

// 6. New activity in Session 2: its record moves to the top, one projection (the record entering the window).
let before = projected();
await workspace.open({ id: "s2", workspace: "team", title: "Session 2", activity: 100 }, counting);
await settle();
console.log(`2. activity in Session 2: ${titles()}; projected ${projected() - before}`);

// 7. Leo pins Session 4: a mark changes its row (pinned first), told as a splice of its record.
before = projected();
await workspace.pin({ person: "leo", session: "s4" }, counting);
await settle();
console.log(`3. pinned Session 4: ${titles()}; projected ${projected() - before}`);

// 8. A rename behind the window: its splice reaches no window, nothing is projected or sent.
before = projected();
await workspace.open({ id: "s0", workspace: "team", title: "Session zero", activity: 0 }, counting);
await settle();
console.log(`4. renamed Session 0 (behind the window): ${titles()}; projected ${projected() - before}`);

// 9. More: the next three records, projected as they enter.
before = projected();
await screen.more(counting);
console.log(`5. more: ${titles()}; projected ${projected() - before}`);

await host.close(context);
await store.close(context);
