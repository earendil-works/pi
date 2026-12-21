// The relays Pis are reached through (`PiRelays`, `pi-relays.ts`, target §19) as relays that are no Radius (test
// plugins): every relay is kept and asked in plugin order, the first answer wins and the relays after it are not asked;
// a relay that doesn't know the id passes it on; with no relay, or none answering, the lookup is `notClaimed`. A route
// that is no page's is `notClaimed` with no relay asked: under the base's prefixes (`/_pi-roam/`, `/_p4/`), also with
// its first segment percent-encoded (Chord's router decodes it before routing), a segment that doesn't decode, a dot
// segment (`.`, `..`, also percent-encoded in either case), which a browser resolves, or a segment decoding to one
// with `/`, `\` or NUL, which the router refuses; a plugin's route (`/x/<plugin>/`), dots inside a segment and encoded
// `/`, `\` or NUL in the query and fragment stay a page's. As Chord's `authenticate`: a relay that throws, also before it makes its
// promise, is reported, naming its plugin, and the next one asked; once the context is aborted no further relay
// starts.

import assert from "node:assert/strict";
import { afterEach, describe, it, type TestContext } from "node:test";
import {
	type Context,
	BACKGROUND_CONTEXT as context,
	contribute,
	defineFacet,
	type PiRoamPrincipal,
	type PluginFacet,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { type PiLookUp, PiRelays } from "@earendil-works/pi-roam/v1/server";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type World, world } from "./world.ts";

/** The Pi id the cases look up. */
const PI = "pi-1";

/** The route the cases look up unless a row names another. */
const ROUTE = "/w/abc?q=1#f";

let w: World | undefined;

afterEach(() => w?.close(context));

/** What a test relay answers for every id (`undefined`: it doesn't know it). */
type Answer = Exclude<PiLookUp, { readonly kind: "notClaimed" }> | undefined;

/** A test relay's plugin and the ids it was asked. */
type Relay = { readonly plugin: PluginFacet<PiRoamPrincipal>; readonly asked: string[] };

/** A relay's plugin named `name`, answering `answer` for every id. */
function relay(name: string, answer: Answer): Relay {
	return looking(name, async () => answer);
}

/** A relay's plugin named `name`, looking every id up with `lookUp`. */
function looking(name: string, lookUp: () => Promise<Answer>): Relay {
	const asked: string[] = [];
	const plugin: PluginFacet<PiRoamPrincipal> = {
		name,
		facet: defineFacet((host) =>
			contribute(host, `${name}.relay`, (self) => {
				self.contribute(PiRelays, {
					lookUp: (pi) => {
						asked.push(pi);
						return lookUp();
					},
				});
			}),
		),
	};
	return { plugin, asked };
}

/** What the composed relays answer for `PI` at `route` in `within` (the case's context unless given). */
async function lookUp(route: string, within: Context = context): Promise<PiLookUp> {
	return (await w!.host.registry(PiRelays, context)).value.lookUp(PI, route, within);
}

/** The Pi relay `test.a` names. */
const NAMED: Answer = { kind: "pi", relay: ids.plugin("test.a"), pi: { server: PI } };

/** What relay `test.b` answers: it can't ask its relay. */
const UNREACHABLE: Answer = { kind: "unreachable", relay: ids.plugin("test.b") };

const NOT_CLAIMED: PiLookUp = { kind: "notClaimed" };

/** A row: the route looked up, what the one relay answers, what the lookup answers, how often the relay was asked. */
type Row = {
	readonly name: string;
	readonly route: string;
	readonly answers: readonly Answer[];
	readonly expected: PiLookUp;
	readonly asked: readonly number[];
};

const ROWS: readonly Row[] = [
	{ name: "is notClaimed with no relay", route: ROUTE, answers: [], expected: NOT_CLAIMED, asked: [] },
	{
		name: "is notClaimed when no relay knows the id",
		route: ROUTE,
		answers: [undefined],
		expected: NOT_CLAIMED,
		asked: [1],
	},
	{
		name: "is a plugin's route's answer (/x/<plugin>/)",
		route: "/x/acme.polls/poll/1",
		answers: [NAMED],
		expected: NAMED!,
		asked: [1],
	},
	{
		name: "is notClaimed for a route under /_pi-roam/, no relay asked",
		route: "/_pi-roam/invite/abc",
		answers: [NAMED],
		expected: NOT_CLAIMED,
		asked: [0],
	},
	{
		name: "is notClaimed for a route under /_p4/, no relay asked",
		route: "/_p4/signed-in",
		answers: [NAMED],
		expected: NOT_CLAIMED,
		asked: [0],
	},
	{
		name: "is notClaimed for a route under /_pi-roam/ percent-encoded, no relay asked",
		route: "/%5Fpi-roam/invite/abc",
		answers: [NAMED],
		expected: NOT_CLAIMED,
		asked: [0],
	},
	{
		name: "is notClaimed for a route under /_p4/ percent-encoded, no relay asked",
		route: "/_p%34/invite/",
		answers: [NAMED],
		expected: NOT_CLAIMED,
		asked: [0],
	},
	{
		name: "is notClaimed for a route whose first segment doesn't decode, no relay asked",
		route: "/%E0%A4%A/w",
		answers: [NAMED],
		expected: NOT_CLAIMED,
		asked: [0],
	},
	{
		name: "is notClaimed for a route with a dot segment .., no relay asked",
		route: "/w/../_p4/signed-in",
		answers: [NAMED],
		expected: NOT_CLAIMED,
		asked: [0],
	},
	{
		name: "is notClaimed for a route with a dot segment percent-encoded, no relay asked",
		route: "/w/%2e%2e/%5Fpi-roam/invite/abc",
		answers: [NAMED],
		expected: NOT_CLAIMED,
		asked: [0],
	},
	{
		name: "is notClaimed for a route with a dot segment . percent-encoded in capitals, no relay asked",
		route: "/w/%2E/abc",
		answers: [NAMED],
		expected: NOT_CLAIMED,
		asked: [0],
	},
	{
		name: "is notClaimed for a route with a segment decoding to /, no relay asked",
		route: "/w/a%2Fb/abc",
		answers: [NAMED],
		expected: NOT_CLAIMED,
		asked: [0],
	},
	{
		name: "is notClaimed for a route with a segment decoding to \\, no relay asked",
		route: "/w/a%5cb/abc",
		answers: [NAMED],
		expected: NOT_CLAIMED,
		asked: [0],
	},
	{
		name: "is notClaimed for a route with a segment decoding to NUL, no relay asked",
		route: "/w/a%00b/abc",
		answers: [NAMED],
		expected: NOT_CLAIMED,
		asked: [0],
	},
	{
		name: "is the answer for a route with an encoded /, \\ or NUL in its query and fragment",
		route: "/w/abc?to=a%2Fb%5c%00#a%2Fb",
		answers: [NAMED],
		expected: NAMED!,
		asked: [1],
	},
	{
		name: "is the answer for a route with dots inside a segment",
		route: "/w/a..b/abc?q=..#..",
		answers: [NAMED],
		expected: NAMED!,
		asked: [1],
	},
];

describe("a Pi's lookup", () => {
	it("is the first answer, in plugin order, the relays after it not asked", async () => {
		const c = relay("test-relay-c", NAMED);
		const b = relay("test-relay-b", UNREACHABLE);
		const a = relay("test-relay-a", undefined);
		w = await world(context, [c.plugin, b.plugin, a.plugin]);
		assert.deepEqual(
			await lookUp(ROUTE),
			{ kind: "unreachable", relay: "test.b" },
			"the first answering relay's answer",
		);
		assert.deepEqual([a.asked, b.asked, c.asked], [[PI], [PI], []], "a passed it on, b answered, c was not asked");
	});

	it("is the next relay's when one throws, the throw reported with its plugin", async (t: TestContext) => {
		const reported = t.mock.method(console, "error", () => {});
		const b = relay("test-relay-b", UNREACHABLE);
		const a = looking("test-relay-a", async () => {
			throw new Error("the relay broke");
		});
		w = await world(context, [a.plugin, b.plugin]);
		assert.deepEqual(
			await lookUp(ROUTE),
			{ kind: "unreachable", relay: "test.b" },
			"the relay after the throwing one answers",
		);
		const lines = reported.mock.calls.map((call) => String(call.arguments[0]));
		assert.ok(
			lines.some((line) => line.includes("the Pi relay of test-relay-a") && line.includes("the relay broke")),
			"the throw reported, naming its plugin",
		);
	});

	it("is the next relay's when one throws before it makes its promise", async (t: TestContext) => {
		t.mock.method(console, "error", () => {});
		const b = relay("test-relay-b", UNREACHABLE);
		const a = looking("test-relay-a", () => {
			throw new Error("the relay broke at once");
		});
		w = await world(context, [a.plugin, b.plugin]);
		const answer = await lookUp(ROUTE).catch((error: unknown) => ({ thrown: String(error) }));
		assert.deepEqual(
			answer,
			{ kind: "unreachable", relay: "test.b" },
			"the relay after the one throwing at once answers",
		);
	});

	it("starts no further relay once the context is aborted", async () => {
		const aborted = new AbortController();
		const b = relay("test-relay-b", UNREACHABLE);
		const a = looking("test-relay-a", async () => {
			aborted.abort();
			return undefined;
		});
		w = await world(context, [a.plugin, b.plugin]);
		const answer = await lookUp(ROUTE, withAbortSignal(aborted.signal, context));
		assert.deepEqual(
			[a.asked, b.asked].map((asked) => asked.length),
			[1, 0],
			"a was asked, b, after the abort, was not",
		);
		assert.deepEqual(answer, NOT_CLAIMED, "notClaimed once aborted");
	});

	for (const c of ROWS) {
		it(c.name, async () => {
			const relays = c.answers.map((answer, index) => relay(`test-relay-${index}`, answer));
			w = await world(
				context,
				relays.map(({ plugin }) => plugin),
			);
			assert.deepEqual(await lookUp(c.route), c.expected, `${c.name}: the answer`);
			assert.deepEqual(
				relays.map(({ asked }) => asked.length),
				c.asked,
				`${c.name}: the relays asked`,
			);
		});
	}
});
