// An ordered member over a changing input (ERNDL-1399): a people picker is one list object per open picker, and its
// rows depend on what is typed. `self.ordered(over, attach)` attaches for the value a writable holds; `search` sets
// the writable. Each new value lets go of the attachment, the picker's list starts again at a first page of the new
// rows (within the same list object: no object per keystroke), and the screen sees one replacement once the new rows
// came. It prints the list after each step: a first page, a `more`, a search (its first page, though every row was
// loaded before), a search typed over before it attached (never shown), and back to the start.
// Run from packages/chord:
//   node --conditions=source --experimental-strip-types test/examples/96-ordered-over-input.ts
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import { listOf, local, method, obj, ordered, type Static, str } from "../../src/contracts/index.ts";
import { createHost, defineFacet, type FollowObserver } from "../../src/host/index.ts";

// 1. The member's rows: people by name.
const Person = obj({ id: str(), name: str() });
type Person = Static<typeof Person>;
const People = ordered(Person, { key: ["id"], order: ["name"] });

const Picker = local("example.picker", {
	version: 1,
	params: { view: str() },
	members: { rows: People, search: method(str()) },
});
const PickerScreen = local("example.picker-screen", {
	version: 1,
	params: { view: str() },
	members: { list: listOf(Person), more: method(), search: method(str()) },
});

// 2. The directory: everyone, and the people whose name starts with what was typed (a real one keeps an index and
// tells changes; this one answers once per attachment, slowly for "Mi", to show an overtaken search).
const everyone = ["Ada", "Anna", "Bea", "Leo", "Lena", "Mia", "Mila", "Max", "Noor"]
	.map((name) => ({ id: name.toLowerCase(), name }))
	.sort((a, b) => People.compare(a, b));
const attached: string[] = [];
async function directory(typed: string, _observer: FollowObserver<unknown>) {
	attached.push(typed === "" ? "(everyone)" : typed);
	if (typed === "Mi") await new Promise((resolve) => setTimeout(resolve, 20));
	const rows = everyone.filter((person) => person.name.startsWith(typed));
	return { value: rows, detach: () => attached.push(`let go of ${typed === "" ? "(everyone)" : typed}`) };
}

const plugin = defineFacet((h) => {
	// 3. The picker's source: one per open picker (`view`); its input is the attempt's writable.
	h.serve(Picker, (_params, self) => {
		const typed = self.writable("");
		return {
			rows: self.ordered<string, Person>(typed, (input, observer) => directory(input, observer)),
			search: async (input) => {
				typed.set(input);
				return null;
			},
		};
	});
	// 4. The picker's list: pages of two over the source; nothing here knows about searches.
	h.serve(PickerScreen, ({ view }, self) => {
		const picker = self.get(Picker, { view });
		const list = self.list("people", picker.rows, { first: 2 });
		return { list: list.value, more: (ctx) => list.more(ctx), search: (input, ctx) => picker.search(input, ctx) };
	});
});

const host = createHost({ onError: console.error });
await host.load([{ name: "example", facet: plugin }], context);
const screen = await host.get(PickerScreen, { view: "v" }, context);
let frames = 0;
(await screen.list.watch(context)).start(async () => void frames++);
const settle = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));
await settle();
const shown = () => {
	const { rows, moreAfter } = screen.list.value;
	return `${rows.map((person) => person.name).join(", ")}${moreAfter ? " …" : ""}`;
};
console.log(`1. first page: ${shown()}`);

// 5. More, until every row is loaded.
for (let page = 0; page < 4; page++) await screen.more(context);
console.log(`2. every row loaded: ${shown()}`);

// 6. A search: the list starts again at a first page of the new rows, one frame.
frames = 0;
await screen.search("M", context);
await settle();
console.log(`3. searched "M": ${shown()} (frames: ${frames})`);

// 7. "Mi" attaches slowly and "Max" is typed before it came: "Mi" is let go of once it resolves, never shown.
await screen.search("Mi", context);
await settle();
await screen.search("Max", context);
await settle(40);
console.log(`4. searched "Mi", then "Max" at once: ${shown()}`);

// 8. Back to everyone: a first page again, not the end loaded before.
await screen.search("", context);
await settle();
console.log(`5. cleared: ${shown()}`);
console.log(`attachments: ${attached.join("; ")}`);

await host.close(context);
