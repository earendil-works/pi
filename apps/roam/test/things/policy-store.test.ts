// The things store's installed policy (`policy-store.ts`, target §4 "Device policy"): a config state installs only
// when newer than the installed one; each install says what changed (the kinds whose registration or merged policy
// changed, a kind that went, the things whose declaration changed, whether a make refusal of the catalog changed); the
// keepers' declarations resolve per id to the strongest layer with what its value runs (a value its kind's schema
// refuses lists nothing); the report counts each kind's restriction and says what came of each entry (by its escaped
// pointer), and an allow or deny on a kind whose things run nothing is a problem told its owners; the report is built
// again only when the compile or the kinds change, and an entry on an interface its owner lets no policy restrict is
// not applied whatever implements it. An interface binds while its owner isn't registered (fail closed). A workspace
// kind's facts go with its registration.

import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
// `/v1` first: the things layer's modules import it, and it re-exports them (`messages.ts`, import order).
import { type KindName, obj, str, type TableItem, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ConfigState, KeptDeclaration, LayerRead } from "@earendil-works/pi-roam/v1/server";
import type { AdminPiConfig, PiConfig } from "../../src/config/pi-config.ts";
import type { InterfaceEntry, KindHook, RegisteredKind } from "../../src/things/contract.server.ts";
import { derivedId } from "../../src/things/keyed-make.ts";
import type { KindFacts } from "../../src/things/kind-facts.ts";
import { policySlice, sameSlice } from "../../src/things/policy.ts";
import { InstalledPolicy } from "../../src/things/policy-store.ts";
import type { WorkspaceKindInfo } from "../../src/things/workspace.ts";
import { collected } from "../until.ts";
import { Board, TestArea } from "./kinds.ts";
import { KEEPER, PROVIDER, SERVER } from "./policies.ts";

const PI = "pi-workspace" as WorkspaceId;

/** A registration of `facts` (the board's data under the facts' name). */
const registered = (facts: KindFacts): TableItem<RegisteredKind> => ({
	value: { ...Board.info, name: facts.kind, served: [], policy: facts },
	plugin: "test",
});

/** The server kind's hooks: what a declaration's prepared value runs. */
const SERVER_HOOKS: TableItem<KindHook> = {
	value: {
		kind: SERVER.kind,
		policy: {
			restrict: {
				runs: {
					prepared: obj({ url: str() }),
					prepare: async (input) => input,
					runsOf: (prepared) => ({ kind: "url", url: (prepared as { url: string }).url }),
					recover: async () => {},
				},
			},
		},
	},
	plugin: "test",
};

/** `pi.json`'s state at `generation`, device policy's layer `admin` (none: absent). */
const state = (generation: number, admin?: AdminPiConfig): ConfigState<PiConfig, AdminPiConfig> => {
	const read: LayerRead<AdminPiConfig> =
		admin === undefined ? { kind: "absent" } : { kind: "read", value: admin, sources: [] };
	return { name: "pi.json", generation, layers: { admin: read, pi: { kind: "absent" } }, problems: [] };
};

/** A declaration of `key` for the server kind at `layer`, its prepared value `prepared`. */
const declaration = (key: string, layer: "admin" | "pi", prepared: unknown): KeptDeclaration => ({
	keeper: KEEPER.keeper,
	kind: SERVER.kind,
	key,
	layer,
	prepared: prepared as KeptDeclaration["prepared"],
	file: KEEPER.file,
	generation: 1,
});

let kinds: Map<KindName, TableItem<RegisteredKind>>;

/** The provider kind's facts as registered now (the registration's one facts object). */
const PROVIDER_FACTS = () => kinds.get(PROVIDER.kind)!.value.policy;
let declarations: KeptDeclaration[];
let interfaces: Map<KindName, TableItem<InterfaceEntry>>;

/** Interface `name`'s owner, its kinds restrictable or not. */
const owner = (name: string, restrict: boolean): [KindName, TableItem<InterfaceEntry>] => [
	name as KindName,
	{ value: { name: name as KindName, versions: [], restrict }, plugin: "test" },
];
let policy: InstalledPolicy;

/** No workspace kinds registered: one map, as a registry's value is until it changes. */
const NO_WORKSPACE_KINDS: ReadonlyMap<KindName, TableItem<WorkspaceKindInfo>> = new Map();
let workspaceKinds: ReadonlyMap<KindName, TableItem<WorkspaceKindInfo>>;

beforeEach(() => {
	kinds = new Map([
		[SERVER.kind, registered(SERVER)],
		[PROVIDER.kind, registered(PROVIDER)],
	]);
	declarations = [];
	workspaceKinds = NO_WORKSPACE_KINDS;
	interfaces = new Map([owner("pi.test.connection", true)]);
	policy = new InstalledPolicy({
		home: "/home/ana",
		pi: () => PI,
		kinds: () => kinds,
		workspaceKinds: () => workspaceKinds,
		hooks: () => new Map([[SERVER.kind, SERVER_HOOKS]]),
		interfaces: () => interfaces,
		declarations: () => declarations,
		keeps: () => [],
		recorded: () => [],
		seed: () => undefined,
	});
});

describe("installing a config state", () => {
	it("installs only a state newer than the installed one", () => {
		policy.config(state(2, { kinds: { "pi.test.server": { make: "none" } } }));
		const installed = policy.now;
		assert.equal(policy.config(state(1)), undefined, "an older state installs nothing");
		assert.equal(policy.now, installed);
		assert.equal(policy.config(state(2)), undefined);
		assert.ok(policy.config(state(3)) !== undefined);
		assert.equal(policy.now?.compiled.generation, 3);
	});

	it("names the kinds whose policy changed and whether a make refusal of the catalog changed", () => {
		policy.config(state(1, { kinds: { "pi.test.server": { allow: [{ url: "https://a/" }] } } }));
		const narrowed = policy.config(state(2, { kinds: { "pi.test.server": { allow: [{ url: "https://b/" }] } } }))!;
		assert.deepEqual([...narrowed.kinds], [SERVER.kind], "only the kind whose policy changed is judged again");
		assert.equal(narrowed.catalog, false, "an allow list refuses no make in the catalog");
		const none = policy.config(state(3, { kinds: { "pi.test.connection": { make: "none" } } }))!;
		assert.deepEqual([...none.kinds].sort(), [PROVIDER.kind, SERVER.kind].sort());
		assert.equal(none.catalog, true);
		const moved = policy.config(state(4, { kinds: { "pi.test.connection": { make: "none" } } }))!;
		assert.deepEqual([...moved.kinds], [], "an unchanged policy judges nothing again");
	});

	it("keeps a kind's policy object across installs that nobody read it in", () => {
		policy.config(state(1));
		const layers = { kinds: { "pi.test.provider": { make: "none" as const } } };
		policy.config(state(2, layers));
		const second = policy.now!;
		policy.config(state(3, layers));
		// Read only now, after the third install: the second install recorded its policy at its own turn.
		assert.ok(
			sameSlice(policySlice(second, PROVIDER_FACTS()), policySlice(policy.now!, PROVIDER_FACTS())),
			"an unchanged kind's policy keeps its object though no reader asked at the install",
		);
	});

	it("compiles again when an interface's owner says its kinds may no longer be restricted", () => {
		policy.config(state(1, { kinds: { "pi.test.connection": { make: "none" } } }));
		assert.equal(policy.now?.compiled.of(PROVIDER_FACTS())?.make.rule, "none");
		interfaces = new Map([owner("pi.test.connection", false)]);
		const change = policy.interfacesChanged()!;
		assert.deepEqual([...change.kinds], [PROVIDER.kind], "the interface's kinds are judged again");
		assert.equal(policy.now?.compiled.of(PROVIDER_FACTS())?.make.rule, "kind");
		assert.equal(
			policy.entries().find(({ at }) => at === "/kinds/pi.test.connection/make")?.status,
			"not-applied",
			"an entry for an interface that can't be restricted isn't applied",
		);
	});

	it("keeps an interface's entry binding while its owner isn't registered (reloading, or off): fail closed", () => {
		interfaces = new Map();
		policy.config(state(1, { kinds: { "pi.test.connection": { make: "none" } } }));
		assert.equal(
			policy.now?.compiled.of(PROVIDER_FACTS())?.make.rule,
			"none",
			"an interface bound while its owner is away",
		);
	});

	it("reports an entry on an interface that can't be restricted as not applied, its kinds all seeded too", () => {
		const seeded = registered({ ...PROVIDER, seeded: true });
		kinds = new Map([[PROVIDER.kind, seeded]]);
		interfaces = new Map([owner("pi.test.connection", false)]);
		policy.config(state(1, { kinds: { "pi.test.connection": { make: "none" } } }));
		const entry = policy.entries().find(({ at }) => at === "/kinds/pi.test.connection/make");
		assert.deepEqual(
			[entry?.status, entry?.text],
			["not-applied", "this interface can't be restricted"],
			"an entry on an unrestrictable interface reported not applied",
		);
	});

	it("judges a kind that registers anew or goes, and tells the catalog", () => {
		policy.config(state(1));
		// The registry's value is a new map at each change.
		kinds = new Map(kinds);
		kinds.delete(PROVIDER.kind);
		const went = policy.resolveAgain()!;
		assert.deepEqual([...went.kinds], [PROVIDER.kind], "a kind that went is judged again");
		kinds = new Map([...kinds, [PROVIDER.kind, registered({ ...PROVIDER })]]);
		const back = policy.resolveAgain()!;
		assert.deepEqual([...back.kinds], [PROVIDER.kind]);
		assert.equal(back.catalog, true);
	});
});

describe("the keepers' declarations", () => {
	it("resolve each id to its strongest layer, with what its value runs", () => {
		declarations = [
			declaration("docs", "pi", { url: "https://pi/" }),
			declaration("docs", "admin", { url: "https://a/" }),
		];
		policy.config(state(1));
		const thing = derivedId(PI, SERVER.kind, "docs");
		assert.deepEqual(policy.now?.declared.get(thing), {
			layer: "admin",
			keeper: KEEPER.keeper,
			file: KEEPER.file,
			runs: { kind: "url", url: "https://a/" },
		});
	});

	it("list nothing for a value its kind's schema refuses", () => {
		declarations = [declaration("bad", "admin", { address: 1 })];
		policy.config(state(1));
		assert.equal(policy.now?.declared.get(derivedId(PI, SERVER.kind, "bad"))?.runs, null);
	});

	it("judge again the things whose declaration changed or went, and keep the map while they say the same", () => {
		declarations = [declaration("docs", "admin", { url: "https://a/" })];
		policy.config(state(1));
		const before = policy.now?.declared;
		assert.ok(before, "the declarations were read");
		assert.deepEqual([...policy.resolveAgain()!.things], [], "an unchanged declaration judges nothing again");
		assert.equal(policy.now?.declared, before);
		declarations = [declaration("docs", "pi", { url: "https://a/" })];
		const lowered = policy.resolveAgain()!;
		assert.deepEqual(
			[...lowered.things],
			[derivedId(PI, SERVER.kind, "docs")],
			"a lowered declaration is judged again",
		);
		declarations = [];
		assert.deepEqual([...policy.resolveAgain()!.things], [derivedId(PI, SERVER.kind, "docs")]);
	});
});

describe("the report", () => {
	it("counts each kind's restriction and says what came of each entry", () => {
		policy.config(
			state(5, {
				kinds: {
					"pi.test.server": { make: "listed", allow: [{ url: "https://a/" }, { url: "https://b/" }] },
					"acme.unknown": { make: "none" },
				},
			}),
		);
		const report = policy.report!;
		assert.equal(report.generation, 5);
		assert.deepEqual(
			report.layers.map(({ layer, read }) => [layer, read]),
			[
				["admin", "read"],
				["pi", "absent"],
			],
		);
		assert.deepEqual(report.kinds.find(({ name }) => name === SERVER.kind)?.restriction, {
			make: "listed",
			allow: 2,
			deny: 0,
			by: "admin",
		});
		const outcome = (at: string) => policy.entries().find((entry) => entry.at === at)?.status;
		assert.equal(outcome("/kinds/pi.test.server/make"), "applied");
		assert.equal(outcome("/kinds/acme.unknown/make"), "waiting", "an entry for no registered kind waits");
	});

	it("tells a kind's owners why an allow makes it unavailable where its things run nothing", () => {
		policy.config(state(2, { kinds: { [PROVIDER.kind]: { allow: [{ url: "https://a/" }] } } }));
		const row = policy.report!.kinds.find(({ name }) => name === PROVIDER.kind);
		assert.deepEqual(row?.restriction, { make: "kind", allow: 0, deny: 0, by: "admin" });
		assert.deepEqual(
			row?.problems.map(({ layer, at, why }) => [layer, at, why.key]),
			[["admin", `/kinds/${PROVIDER.kind}/allow`, "policyNeedsRuns"]],
		);
	});

	it("names each entry by its pointer, a kind name's slash and tilde escaped", () => {
		policy.config(state(3, { kinds: { "acme/odd~kind": { make: "none" } } }));
		assert.deepEqual(
			policy.entries().map(({ at }) => at),
			["/kinds/acme~1odd~0kind/make"],
		);
	});

	it("is built again only when what it reads changes: a declarations change keeps it, a kinds change doesn't", () => {
		policy.config(state(1, { kinds: { [SERVER.kind]: { make: "none" } } }));
		const report = policy.report;
		const entries = policy.entries();
		declarations = [declaration("docs", "admin", { url: "https://a/" })];
		policy.resolveAgain();
		assert.equal(policy.report, report, "the same report after a declarations change");
		assert.equal(policy.entries(), entries, "the same entries after a declarations change");
		kinds = new Map(kinds);
		policy.resolveAgain();
		assert.notEqual(policy.report, report, "a new report after a kinds change");
	});

	it("reports no entry of an unreadable layer, nothing applied from it", () => {
		const unreadable = state(1);
		policy.config({ ...unreadable, layers: { ...unreadable.layers, admin: { kind: "unreadable", problems: [] } } });
		assert.deepEqual(policy.entries(), []);
		assert.equal(policy.report?.layers[0]?.read, "unreadable");
	});
});

describe("the workspace kinds' facts", () => {
	it("go with their registration", async () => {
		let info: WorkspaceKindInfo | undefined = { ...TestArea.info };
		workspaceKinds = new Map([[info.name, { value: info, plugin: "test" }]]);
		policy.config(state(1, { kinds: { [info.name]: { make: "none" } } }));
		assert.ok(
			policy.report?.kinds.some(({ name }) => name === info!.name),
			"its facts read for the report",
		);
		const registered = new WeakRef(info);
		info = undefined;
		workspaceKinds = NO_WORKSPACE_KINDS;
		policy.resolveAgain();
		assert.equal(await collected([registered]), true, "the registration and its facts collected");
	});
});
