// Device policy's test fixtures (`policy-compile.ts`, `policy.ts`): kinds as policy reads them, layers, snapshots and
// rows, shared by the policy's tests; and the policy where nothing restricts, for the things layer's other tests (an
// installed snapshot of no layers, a kind's data with its facts as `thingServer` registers them).

import type { KindInfo, KindName, PluginName, ThingId } from "@earendil-works/p4/v1";
import type { RegisteredKind } from "../../src/things/contract.server.ts";
import { type KindFacts, kindFactsOf } from "../../src/things/kind-facts.ts";
import type { JudgedRow, LockEntry, PolicyNow } from "../../src/things/policy.ts";
import { compilePolicy, type KindEntry, type LayerInput, type ThingRuns } from "../../src/things/policy-compile.ts";
import { SET, UNJUDGED } from "../../src/things/tables.ts";

/** The server's home in the fixtures. */
export const HOME = "/home/ana";

/** The interfaces device policy may restrict in the fixtures: the connection and the machines' (not the vault's). */
export const RESTRICTABLE: ReadonlySet<KindName> = new Set([
	"pi.test.connection" as KindName,
	"pi.environments.machine" as KindName,
]);

/** The first compile's generation, home and restrictable interfaces. */
export const AT = { generation: 1, home: HOME, restrictable: RESTRICTABLE };

/** A kind's facts, all optional parts left out. */
const facts = (kind: string, more: Partial<KindFacts>): KindFacts => ({
	kind: kind as KindName,
	level: "thing",
	implements: "",
	restrict: "none",
	seeded: false,
	values: undefined,
	withholds: undefined,
	...more,
});

/** A runs kind (an MCP server's shape). */
export const SERVER = facts("pi.test.server", { restrict: "runs" });

/** A restrictable kind implementing the connection interface `pi.test.connection` (a model provider's shape). */
export const PROVIDER = facts("pi.test.provider", { implements: "pi.test.connection" as KindName, restrict: "make" });

/** A sibling of `PROVIDER` that declares a `restrict` but sets no entry of its own. */
export const SIBLING = facts("pi.test.sibling", { implements: "pi.test.connection" as KindName, restrict: "make" });

/** A third party's kind of the same interface that declares no `restrict`. */
export const FOREIGN = facts("acme.provider", { implements: "pi.test.connection" as KindName });

/** A seeded kind implementing a machines' interface (This device's shape: `pi.environments.machine`). */
export const DEVICE = facts("pi.test.this-device", {
	implements: "pi.environments.machine" as KindName,
	seeded: true,
});

/** A kind implementing the machines' interface, not seeded (an SSH machine's shape). */
export const MACHINE = facts("pi.test.machine", {
	implements: "pi.environments.machine" as KindName,
	restrict: "make",
});

/** A kind implementing an interface device policy may not restrict, declaring no `restrict` (a key vault's shape). */
export const VAULT = facts("pi.test.vault", { implements: "pi.test.vaults" as KindName });

/** A kind nothing restricts (a note's shape). */
export const NOTE = facts("pi.test.note", {});

/** A workspace kind. */
export const SPACE = facts("pi.test.space", { level: "workspace" });

/** Device policy's layer with `kinds`. */
export const admin = (kinds: Record<string, KindEntry>): LayerInput => ({
	layer: "admin",
	label: "device policy",
	kinds,
	unreadable: undefined,
});

/** The organization's layer with `kinds`. */
export const organization = (kinds: Record<string, KindEntry>): LayerInput => ({
	layer: "organization",
	label: "organization",
	kinds,
	unreadable: undefined,
});

/** Device policy's layer, unreadable with nothing held. */
export const UNREADABLE: LayerInput = { ...admin({}), unreadable: "device policy can't be read" };

/** What a thing runs at `u`. */
export const url = (u: string): ThingRuns => ({ kind: "url", url: u });

/** A snapshot of `layers` compiled, with `more` of its parts. */
export const now = (layers: readonly LayerInput[], more: Partial<PolicyNow> = {}): PolicyNow => ({
	compiled: compilePolicy(layers, AT),
	gates: new Map(),
	locked: new Map(),
	declared: new Map(),
	keeps: new Map(),
	...more,
});

/** Row `thing` running `runs` (set; `undefined`: unjudged), with `more` of its columns. */
export const row = (thing: string, runs: ThingRuns | undefined, more: Partial<JudgedRow> = {}): JudgedRow => ({
	thing: thing as ThingId,
	runsState: runs === undefined ? UNJUDGED : SET,
	...(runs === undefined ? {} : { runs }),
	keptBy: "",
	keptFile: "",
	...more,
});

/** A lock of device policy on seed `seed` with `fields` (no registration the judgements read). */
export const lockOf = (seed: string, fields: LockEntry["fields"] = new Map()): LockEntry => ({
	by: "admin",
	seed: seed as ThingId | "",
	// The judgements never read the registration: a fence the store compares by identity.
	registration: {} as RegisteredKind,
	fields,
});

/** The MCP plugin's keeper name and file in the fixtures. */
export const KEEPER = { keeper: "pi.mcp" as PluginName, file: "mcp.json" };

/** A snapshot nothing restricts: no layer, no lock, no declaration. */
export const OPEN_POLICY: PolicyNow = now([]);

/** Kind `info` with its policy facts, as a registration carries them (no policy part). */
export function withFacts<I extends KindInfo>(info: I): I & { readonly policy: KindFacts } {
	return { ...info, policy: kindFactsOf(info, undefined) };
}
