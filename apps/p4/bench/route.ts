// The address's numbers (ERNDL-1254, ERNDL-1409, target §21): a navigation as the page makes it, the address parsed
// into a route (`routeOf`) and its target's address formatted back (`targetPath`), over the addresses of target §21's
// table (home, `/me`, a workspace, a thing, a person and a group at their full paths, each with an app or a view, with
// and without a piece, a Settings face, an app's piece two levels deep, a Super Admin tab key, an escaped id, an
// unknown path). Measured: navigations per second (each sample 100,000 navigations, the first sample apart as cold) and
// the JS heap allocated per navigation. p3's side (`--app p3`, `support/route-p3-side.ts`: p3's own `routeOf` and
// `targetPath`, copied) records the same names, so `bench:compare -- --against p3 route` pairs them; the budget is "no
// slower than p3". Pure functions in one process: no server, nothing launched. Run from apps/p4 with Node 26, through
// heavy.sh bench (or `bench:compare`):
//   node --conditions=source --disable-warning=ExperimentalWarning bench/route.ts [--app p3]

import { performance } from "node:perf_hooks";
import { parseArgs } from "node:util";
import { routeOf, targetPath } from "../src/api/v1/route.ts";
import { benchResults } from "./support/result.ts";
import { navigation as p3Navigation } from "./support/route-p3-side.ts";

/** The addresses a navigation goes to, as target §21's table has them. */
const ADDRESSES: readonly string[] = [
	"/",
	"/me",
	"/w/pi-0a1e/ws-7b1c",
	"/w/pi-0a1e/ws-7b1c?app=things.admin",
	"/w/pi-0a1e/ws-7b1c/settings",
	"/w/pi-0a1e/ws-7b1c/t/th-3f2a?view=notes.notes",
	"/w/pi-0a1e/ws-7b1c/t/th-3f2a/settings",
	"/w/pi-0a1e/ws-7b1c/p/anna?view=people.person",
	"/w/pi-0a1e/ws-7b1c/g/ops?view=people.group",
	"/w/pi-0a1e/coding/p3/deploy-fix?app=coding.app",
	"/w/pi-0a1e/coding/p3/deploy-fix/-/checklist/item-4?app=coding.app",
	"/w/pi-0a1e/ws-7b1c/-/w.p3~settings/t.ws-7b1c.th-3f2a~v.notes.notes?app=things.admin",
	"/w/pi-0a1e/ws%207b1c/t/th%2F3f2a?view=notes.notes",
	"/elsewhere/entirely",
];

/** One navigation as p4's page makes it: the address parsed, then its target's address formatted back. */
function p4Navigation(at: string): string {
	const route = routeOf(at);
	return route.kind === "target" ? targetPath(route.path, route.target, route.face, route.piece) : at;
}

const { values } = parseArgs({ options: { app: { type: "string" } } });
if (values.app !== undefined && values.app !== "p3") throw new Error(`bench: --app takes only p3, not ${values.app}`);
const navigate = values.app === "p3" ? p3Navigation : p4Navigation;

/** How many navigations one sample times. */
const PER_SAMPLE = 100_000;

/** Times `PER_SAMPLE` navigations over the addresses in turn: navigations per second. */
function sample(): number {
	let kept = 0;
	const start = performance.now();
	for (let i = 0; i < PER_SAMPLE; i++) kept += navigate(ADDRESSES[i % ADDRESSES.length]!).length;
	const elapsed = performance.now() - start;
	// The formatted lengths are kept, so no navigation is optimized away.
	if (kept === 0) throw new Error("bench: no address formatted");
	return (PER_SAMPLE / elapsed) * 1000;
}

const results = benchResults("route");
const RUNS = results.runs(20, 10);
const cold = sample();
results.opsPerSecond(
	"route: a navigation (parse and format)",
	Array.from({ length: RUNS }, () => sample()),
	{ cold },
);
let next = 0;
results.allocated(
	"route: a navigation (parse and format), allocated",
	() => {
		navigate(ADDRESSES[next++ % ADDRESSES.length]!);
	},
	PER_SAMPLE,
);
await results.write();
