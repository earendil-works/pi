// Ticks across versions (D149, D153): a contract's ticks are part of its fingerprint and change with `evolve`'s tick
// edits (`addTick`, `removeTick`, `renameTick`, `changeTick`, `splitTick`), composed in order. `tickMapping` maps tick
// names written at an older version (a stored grant row) to today's: a rename to its new name, a split to all its
// targets, a removed tick to none. A consumer of an older version that the provider accepts is bound with its own
// version's names: a renamed tick reads back under its old name, a split tick only when every target is granted, and
// the members by name under the current grant.
// Run from packages/chord:
//   node --conditions=source --experimental-strip-types test/examples/85-tick-versions.ts
import { BACKGROUND_CONTEXT } from "../../src/context/index.ts";
import {
	arr,
	evolve,
	hostKind,
	local,
	map,
	method,
	obj,
	remote,
	str,
	tickMapping,
	ticksOf,
} from "../../src/contracts/index.ts";
import { allow, createHost, defineFacet } from "../../src/host/index.ts";
import { constant } from "../../src/state/index.ts";

const context = BACKGROUND_CONTEXT;

type Principal = { kind: "person"; id: string } | { kind: "server" };

const Server = hostKind("server");

// 1. Version 1: `read` gives the list, `write` adds, edits and removes, `export` is a tick of its own.
const DocsV1 = remote("example.docs", {
	version: 1,
	params: { doc: str() },
	hostAddress: () => Server(),
	state: { list: arr(str()) },
	methods: { add: method(str()), edit: method(obj({ at: str(), text: str() })), remove: method(str()) },
	ticks: { read: { gives: ["list"] }, write: { gives: ["add", "edit", "remove"] }, export: {} },
});

// 2. Version 2: `export` is renamed `download`, `write` is split into `compose` (add, edit) and `prune` (remove). Each
//    edit sees the draft as the edits before it left it; the fingerprint changes, the members do not.
const DocsV2 = evolve(DocsV1, (e) =>
	e
		.renameTick("export", "download")
		.splitTick("write", { compose: { gives: ["add", "edit"] }, prune: { gives: ["remove"] } }),
);
console.log(
	"1. v2's ticks:",
	ticksOf(DocsV2)
		.map(({ name, gives }) => `${name} [${gives}]`)
		.join(", "),
);

// 3. Grant rows stored at version 1 read as today's ticks: `write` gives both halves, `export` reads as `download`.
const rows = ["read", "write", "export", "stale"];
const mapping = tickMapping(DocsV2, 1)!;
console.log(
	"2. rows written at v1:",
	rows.map((tick) => `${tick} -> [${mapping.get(tick) ?? "unknown at v1"}]`).join(", "),
);
console.log("   a row of v3 (a newer plugin wrote it):", tickMapping(DocsV2, 3));

// 4. A provider of v2 that still accepts v1, admitting by a role; a consumer of each version on the server.
const Roles = local("example.docs-roles", {
	version: 1,
	params: {},
	members: { roles: map(arr(str())), set: method(obj({ person: str(), ticks: arr(str()) })) },
});
const facet = defineFacet<Principal>((host) => {
	host.serve(Roles, (_params, self) => {
		const roles = self.writable<Record<string, string[]>>({ server: ["read", "compose", "prune", "download"] });
		return {
			roles: self.derive([roles], ([value]) => value),
			set: async ({ person, ticks }) => {
				roles.set({ ...roles.value, [person]: ticks });
				return null;
			},
		};
	});
	host.serve(
		DocsV2,
		() => ({ list: () => constant(["a"]), add: async () => null, edit: async () => null, remove: async () => null }),
		{
			admit: (_params, principal, self) =>
				self.derive([self.get(Roles, {}).roles], ([roles]) => {
					const ticks = roles[principal.kind === "person" ? principal.id : "server"] ?? [];
					return allow({ granted: ticks as ("read" | "compose" | "prune" | "download")[] });
				}),
			accepts: { 1: {} },
		},
	);
});
const server = createHost<Principal>({ address: Server(), principal: { kind: "server" }, onError: console.error });
await server.load([{ name: "@example/docs", facet }], context);
const current = await server.get(DocsV2, { doc: "d" }, context);
const older = await server.get(DocsV1, { doc: "d" }, context);
console.log("3. v2 consumer granted:", [...current.granted].sort().join(", "));
console.log("   v1 consumer granted:", [...older.granted].sort().join(", "));

// 5. Granted only `compose`: a v1 consumer has no `write` (half of it is not granted), but `add` and `edit` by name.
const roles = await server.get(Roles, {}, context);
await roles.set({ person: "server", ticks: ["read", "compose"] }, context);
// The new decision reaches the reference once the roles' commit ran it: poll its granted names for it (bounded).
for (let turn = 0; older.granted.has("write"); turn++) {
	if (turn === 1000) throw new Error("the new decision did not reach the v1 consumer");
	await new Promise((resolve) => setTimeout(resolve, 1));
}
console.log("4. v1 consumer granted:", [...older.granted].sort().join(", "), "| remove:", older.remove);

current.release();
older.release();
await server.close(context);
