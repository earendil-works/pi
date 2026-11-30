// Lists over an ordered source (ERNDL-1317): a workspace's things live in memory, kept sorted by an index (here a plain
// array standing in for the things layer's access index). A local contract declares them as an ordered member,
// `ordered(Thing, { key, order })`; its provider hands Chord the index's rows with `self.ordered(attach)`, attached only
// while some list reads them. Each screen is a list object of its own over the shared source: `self.list(name,
// ref.rows, { first })` keeps the rows from the start through one end, takes each change as the splices that reach
// its window, reads `more` from the rows in memory at its call, and knows exactly whether rows follow. No SQL anywhere.
// Run from packages/chord:
//   node --conditions=source --experimental-strip-types test/examples/87-ordered-lists.ts
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import { bool, listOf, local, method, obj, ordered, type Static, str } from "../../src/contracts/index.ts";
import {
	createHost,
	defineFacet,
	type FollowAttachment,
	type FollowObserver,
	sortedSplices,
} from "../../src/host/index.ts";

// 1. The rows and their order: shown things first, then by name; the id makes the order total.
const Thing = obj({ thing: str(), name: str(), hidden: bool() });
type Thing = Static<typeof Thing>;
const Things = ordered(Thing, { key: ["thing"], order: ["hidden", "name"] });

// 2. The source: one per workspace (equal params, one object, one attachment for every screen of it).
const WorkspaceThings = local("example.workspace-things", {
	version: 1,
	params: { workspace: str() },
	members: { rows: Things },
});

// 3. A screen: its own list (its own end) and `more`.
const ThingsScreen = local("example.things-screen", {
	version: 1,
	params: { workspace: str(), view: str() },
	members: { list: listOf(Thing), more: method() },
});

// 4. The "index": every thing of the workspace, sorted with the member's own comparison; a change recomputes the
// array and tells its observers the splices `sortedSplices` finds (rows that stayed equal keep their objects).
let rows: Thing[] = ["kettle", "lamp", "atlas", "rope", "map", "drum", "tent", "fan"]
	.map((name) => ({ thing: name, name, hidden: false }))
	.sort((a, b) => Things.compare(a, b));
const observers = new Set<FollowObserver<unknown>>();
let attaches = 0;
const attach = async (observer: FollowObserver<unknown>): Promise<FollowAttachment<Thing[]>> => {
	attaches++;
	observers.add(observer);
	return { value: rows, detach: () => void observers.delete(observer) };
};
const change = (next: Thing[]) => {
	const after = [...next].sort((a, b) => Things.compare(a, b));
	const ops = sortedSplices(rows, after, Things);
	rows = after;
	for (const observer of observers) observer.advance({ kind: "value", value: rows, ops, retired: false }, context);
};

const plugin = defineFacet((h) => {
	h.serve(WorkspaceThings, (_params, self) => ({ rows: self.ordered<Thing>(attach) }));
	h.serve(ThingsScreen, ({ workspace }, self) => {
		const list = self.list("things", self.get(WorkspaceThings, { workspace }).rows, { first: 3 });
		return { list: list.value, more: (ctx) => list.more(ctx) };
	});
});

const host = createHost({ onError: console.error });
await host.load([{ name: "example", facet: plugin }], context);
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const names = (list: { readonly rows: readonly Thing[] }) => list.rows.map((thing) => thing.name).join(", ");

// 5. Two screens of one workspace: one attachment, two windows.
const phone = await host.get(ThingsScreen, { workspace: "w", view: "phone" }, context);
const desk = await host.get(ThingsScreen, { workspace: "w", view: "desk" }, context);
const phoneList = await phone.list.watch(context);
const deskList = await desk.list.watch(context);
phoneList.start(async () => {});
deskList.start(async () => {});
await desk.more(context);
console.log(`5. phone: ${names(phone.list.value)} (more after: ${phone.list.value.moreAfter})`);
console.log(`   desk:  ${names(desk.list.value)}; attachments: ${attaches}`);

// 6. A thing linked meanwhile appears in place, on the screens whose window it falls in; the desk keeps its pages.
change([...rows, { thing: "compass", name: "compass", hidden: false }]);
await settle();
console.log(`6. phone: ${names(phone.list.value)}`);
console.log(`   desk:  ${names(desk.list.value)}`);

// 7. A change behind both windows sends nothing (the phone only learns there is more behind it).
change([...rows, { thing: "zip", name: "zip", hidden: false }]);
await settle();
console.log(`7. after "zip": desk still ${names(desk.list.value)}`);

// 8. Hiding a thing moves it behind the shown ones: out of the windows, one splice each.
change(rows.map((thing) => (thing.name === "atlas" ? { ...thing, hidden: true } : thing)));
await settle();
console.log(`8. atlas hidden: phone ${names(phone.list.value)}`);

// 9. `more` reads the next page from the rows in memory, at once; at the end, moreAfter turns false exactly.
await phone.more(context);
await phone.more(context);
await phone.more(context);
console.log(`9. phone: ${names(phone.list.value)} (more after: ${phone.list.value.moreAfter})`);

// 10. Nobody reads: a microtask later the source lets go of the index.
await phoneList.stop();
await deskList.stop();
await settle();
console.log(`10. observers attached: ${observers.size}`);

await host.close(context);
