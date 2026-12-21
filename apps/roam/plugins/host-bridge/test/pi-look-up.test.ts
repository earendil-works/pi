// The desktop apps' command `pi-look-up` (`pi-look-up.ts`), the host bridge's server facet alone beside a relay that is
// no Radius (a test plugin answering what the case sets): it answers what the relays (`PiRelays`) answer for the Pi id
// it was given, each kind as it is (`pi`, `signedOut`, `unreachable`, `notClaimed`), the relay asked the id alone.
// Arguments that are no `{ "pi": <id of
// letters, digits, ".", "_", "-", 1 to 128>, "route": <path from "/", no second "/" after it, at most 8192> }` are
// refused before any relay is asked, one row per guard. A route that is no page's is the registry's
// (`test/things/pi-relays.test.ts`); with the radius plugin: `plugins/radius/test/pi-relay.test.ts`.
//
// One facet host for the file: the cases share only the relay, whose answer each case sets before it asks.

import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	contribute,
	defineFacet,
	type JsonValue,
	type PiRoamPrincipal,
	type PluginFacet,
} from "@earendil-works/pi-roam/v1";
import { type PiLookUp, PiRelays, ServerCommands } from "@earendil-works/pi-roam/v1/server";
import { ids, type TestedPlugin, testPlugin } from "@earendil-works/pi-roam/v1/testing";

/** The plugin's folder. */
const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** The relay's plugin name. */
const RELAY = ids.plugin("test.relay");

/** The Pi id and route the answering rows look up. */
const PI = "01a27dfb-bc79-7167-abde-65baaf6a6e4f";
const ROUTE = "/at/w/abc?app=pi.coding.app#f";

/** The Pi ids the relay was asked in this case, in order. */
let asked: string[] = [];

/** What the relay answers in this case (`undefined`: it doesn't know the id). */
let answer: Exclude<PiLookUp, { readonly kind: "notClaimed" }> | undefined;

/** A relay answering `answer` for every id, each id asked kept in `asked`. */
const RELAY_PLUGIN: PluginFacet<PiRoamPrincipal> = {
	name: "test-relay",
	facet: defineFacet((host) =>
		contribute(host, "test-relay.relay", (self) => {
			self.contribute(PiRelays, {
				lookUp: async (pi) => {
					asked.push(pi);
					return answer;
				},
			});
		}),
	),
};

let t: TestedPlugin<PiRoamPrincipal>;

before(async () => {
	t = await testPlugin(ROOT, { kind: "server", stubs: [RELAY_PLUGIN] }, context);
});

after(() => t?.close(context));

beforeEach(() => {
	asked = [];
	answer = undefined;
});

/** What `pi-look-up` answers for `args`. */
async function lookUp(args: JsonValue | undefined): Promise<unknown> {
	return (await t.host.registry(ServerCommands, context)).value.get("pi-look-up")!.run(context, args);
}

/** The Pi the relay names. */
const NAMED: Extract<PiLookUp, { readonly kind: "pi" }> = { kind: "pi", relay: RELAY, pi: { server: PI } };

/** A row: what the relay answers, what the command answers then. */
type Answering = { readonly name: string; readonly relay: typeof answer; readonly expected: JsonValue };

const ANSWERING: readonly Answering[] = [
	{ name: "answers a Pi the relay names", relay: NAMED, expected: NAMED },
	{
		name: "answers signedOut as the relay says it",
		relay: { kind: "signedOut", relay: RELAY },
		expected: { kind: "signedOut", relay: RELAY },
	},
	{
		name: "answers unreachable as the relay says it",
		relay: { kind: "unreachable", relay: RELAY },
		expected: { kind: "unreachable", relay: RELAY },
	},
	{ name: "answers notClaimed when no relay knows the id", relay: undefined, expected: { kind: "notClaimed" } },
];

/** A row: arguments one guard refuses. */
type Refused = { readonly name: string; readonly args: JsonValue | undefined };

const REFUSED: readonly Refused[] = [
	{ name: "refuses arguments of another shape", args: { pi: 5, route: "/" } },
	{ name: "refuses an argument besides the id and the route", args: { pi: PI, route: "/", more: true } },
	{ name: "refuses an empty id", args: { pi: "", route: "/" } },
	{ name: "refuses an id over 128 characters", args: { pi: "a".repeat(129), route: "/" } },
	{ name: "refuses an id with another character", args: { pi: "acme/1", route: "/" } },
	{ name: "refuses a route not starting with /", args: { pi: PI, route: "w/abc" } },
	{ name: "refuses a route starting with //", args: { pi: PI, route: "//elsewhere.example/" } },
	{ name: "refuses a route with a space", args: { pi: PI, route: "/w/a b" } },
	{ name: "refuses a route over 8192 characters", args: { pi: PI, route: `/${"a".repeat(8192)}` } },
];

describe("pi-look-up", () => {
	for (const c of ANSWERING) {
		it(c.name, async () => {
			answer = c.relay;
			assert.deepEqual(await lookUp({ pi: PI, route: ROUTE }), c.expected, `${c.name}: the answer`);
			assert.deepEqual(asked, [PI], `${c.name}: what the relay was asked`);
		});
	}

	it("takes an id of 128 characters and a route of 8192", async () => {
		const longest = { pi: "a".repeat(128), route: `/${"a".repeat(8191)}` };
		assert.deepEqual(await lookUp(longest), { kind: "notClaimed" }, "the longest id and route taken");
	});

	for (const c of REFUSED) {
		it(`${c.name}, before asking a relay`, async () => {
			answer = NAMED;
			await assert.rejects(lookUp(c.args), { code: "invalid" }, `${c.name}: refused`);
			assert.deepEqual(asked, [], `${c.name}: no relay was asked`);
		});
	}
});
