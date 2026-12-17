// Benchmark of admissions over contracts with many ticks (ERNDL-1304, the issue's 43- and 4,096-name cases): N objects
// on one host whose admissions all derive from one source of granted names.
//   1. 43 ticks, re-read: the source changes, every admission reads the same 31 names (nothing may be rebuilt).
//   2. 43 ticks, changed: every round grants 31 names, one of them another than the round before (all rebuilt).
//   3. 4,096 ticks, a new combination: every round grants one name never granted before (all rebuilt; a decision
//      above 60 ticks compares sorted names).
//   4. 100 ticks, everything re-read: every admission grants all of them (the branch lists `admin`, which gives the
//      other 99; main lists the 100 flags), the same at every round (nothing may be rebuilt).
//   5. 100 ticks, everything and one alternating (all rebuilt).
// Each case reports its time per object (median of the rounds after the warm-up).
// Run by hand from packages/chord (not in CI), on an otherwise idle machine:
//   node --conditions=source --experimental-strip-types test/bench/admission-names.ts [N=100] [rounds=60]
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import { arr, hostKind, int, local, method, obj, remote, str } from "../../src/contracts/index.ts";
import { defineDocument } from "../../src/documents/index.ts";
import { allow, createHost, defineFacet, type FacetHost } from "../../src/host/index.ts";
import { constant } from "../../src/state/index.ts";

const N = Number(process.argv[2] ?? 100);
const ROUNDS = Number(process.argv[3] ?? 60);
const WARM_UP = 10;

type Principal = { kind: "server" } | { kind: "person"; id: string };

const Server = hostKind("server");

/** The names `t0000` to `t<count - 1>`. */
const namesOf = (count: number) => Array.from({ length: count }, (_, index) => `t${String(index).padStart(4, "0")}`);

/** The types of a contract `wide` makes: its ticks are many, named at runtime (typed as the first). */
const Shape = remote("bench.shape", {
	version: 1,
	params: { id: str() },
	hostAddress: () => Server(),
	state: { name: str() },
	ticks: { t0000: {} },
});

/**
 * A contract of `count` ticks of their own (no `gives`), named by `namesOf`, and with `admin` the tick `admin` that
 * gives all of them.
 */
function wide(name: string, count: number, admin = false): typeof Shape {
	const declare = remote as unknown as (name: string, declaration: object) => typeof Shape;
	const names = namesOf(count);
	const ticks = Object.fromEntries([
		...names.map((tick) => [tick, {}] as const),
		...(admin ? [["admin", { gives: names }] as const] : []),
	]);
	return declare(name, {
		version: 1,
		params: { id: str() },
		hostAddress: () => Server(),
		state: { name: str() },
		ticks,
	});
}

const Small = wide("bench.small", 43);
const Large = wide("bench.large", 4096);
const Admin = wide("bench.admin", 99, true);

/** What an admission granting all of `Admin`'s ticks lists: `admin`, which gives the other 99. */
const everything = (_names: readonly string[]) => ["admin"];

const Roles = defineDocument("roles", {
	schema: obj({ names: arr(str()), touched: int() }),
	version: 1,
	initial: () => ({ names: [] as string[], touched: 0 }),
});
const Access = local("bench.access", {
	version: 1,
	params: {},
	members: { roles: obj({ names: arr(str()), touched: int() }), grant: method(arr(str())), touch: method(int()) },
});

let built = 0;

/** Serves `Type`: each object admitted with the names the source holds. */
function serveWide(h: FacetHost<Principal>, Type: typeof Shape): void {
	h.serve(
		Type,
		({ id }) => {
			built++;
			return { name: constant(id) };
		},
		{
			admit: (_p, _principal, self) =>
				self.derive([self.get(Access, {}).roles], ([r]) => allow({ granted: r.names as "t0000"[] })),
		},
	);
}

const facet = defineFacet<Principal>((h) => {
	h.serve(Access, (_, self) => {
		const state = self.document(Roles);
		return {
			roles: state,
			grant: async (names, ctx) => {
				await state.change((draft) => {
					draft.names = names;
				}, ctx);
				return null;
			},
			touch: async (touched, ctx) => {
				await state.change((draft) => {
					draft.touched = touched;
				}, ctx);
				return null;
			},
		};
	});
	serveWide(h, Small);
	serveWide(h, Large);
	serveWide(h, Admin);
});

const host = createHost<Principal>({ address: Server(), principal: { kind: "server" }, onError: console.error });
await host.load([{ name: "@bench/admission-names", facet }], context);
const access = await host.get(Access, {}, context);
const turn = () => new Promise<void>((resolve) => setImmediate(resolve));
const median = (list: number[]) => [...list].sort((x, y) => x - y)[Math.floor(list.length / 2)]!;

/** Runs `round` ROUNDS times and prints its median time per object after the warm-up. */
async function measure(name: string, round: (index: number) => Promise<void>): Promise<void> {
	const times: number[] = [];
	for (let index = 0; index < ROUNDS; index++) {
		const start = performance.now();
		await round(index);
		times.push(performance.now() - start);
	}
	console.log(`${name}: ${((median(times.slice(WARM_UP)) * 1000) / N).toFixed(2)} µs per object`);
}

/** N references to `Type`, live. */
function held(Type: typeof Shape) {
	return Promise.all(Array.from({ length: N }, (_, id) => host.get(Type, { id: `o${id}` }, context)));
}

/** Waits until every one of `references` is granted `name` or, with `granted` false, is not. */
async function grantedAs(
	references: { readonly granted: ReadonlySet<string> }[],
	name: string,
	granted: boolean,
): Promise<void> {
	while (!references.every((ref) => ref.granted.has(name) === granted)) await turn();
}

console.log(`${N} admitted objects per contract on one host, ${ROUNDS} rounds (Node ${process.versions.node})`);
const small = namesOf(43);
await access.grant(small.slice(0, 31), context);
const smalls = await held(Small);
await grantedAs(smalls, small[30]!, true);
let before = built;
await measure("1. 43 ticks, re-read, the same 31 names", async (index) => {
	await access.touch(index + 1, context);
	await turn();
});
if (built !== before) throw new Error(`a re-read of the same names rebuilt ${built - before} objects`);
before = built;
await measure("2. 43 ticks, 31 names, one changed", async (index) => {
	// The 31st name alternates between two of the twelve others.
	const last = small[31 + (index % 2)]!;
	await access.grant([...small.slice(0, 30), last], context);
	await grantedAs(smalls, last, true);
});
if (built - before !== ROUNDS * N) throw new Error(`expected ${ROUNDS * N} rebuilds, counted ${built - before}`);
for (const reference of smalls) reference.release();

const large = namesOf(4096);
await access.grant([large[0]!], context);
const larges = await held(Large);
await grantedAs(larges, large[0]!, true);
before = built;
await measure("3. 4,096 ticks, a new combination", async (index) => {
	const name = large[index + 1]!;
	await access.grant([name], context);
	await grantedAs(larges, name, true);
});
if (built - before !== ROUNDS * N) throw new Error(`expected ${ROUNDS * N} rebuilds, counted ${built - before}`);
for (const reference of larges) reference.release();

const ninetyNine = namesOf(99);
const all = everything(ninetyNine);
await access.grant(all, context);
const admins = await held(Admin);
await grantedAs(admins, ninetyNine[98]!, true);
before = built;
await measure("4. 100 ticks, everything re-read", async (index) => {
	await access.touch(index + 1_000, context);
	await turn();
});
if (built !== before) throw new Error(`a re-read of everything rebuilt ${built - before} objects`);
before = built;
await measure("5. 100 ticks, everything and one alternating", async (index) => {
	const whole = index % 2 === 1;
	await access.grant(whole ? all : [ninetyNine[0]!], context);
	await grantedAs(admins, ninetyNine[98]!, whole);
});
if (built - before !== ROUNDS * N) throw new Error(`expected ${ROUNDS * N} rebuilds, counted ${built - before}`);
process.exit(0);
