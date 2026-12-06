// `plugin(name)` (`src/api/v1/plugin.ts`, target §2 "Names"): every method declares `<package>.<short>` (a catalog
// its package's name, or `<package>.<short>` for a second one; a route under `/x/<package>/`), the names keep their
// literal types, and it refuses a package name that is no lowercase npm name of Chord's name characters, the base's
// `p4`, and a short name holding `.`, `/`, `@` or other characters.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { bool, int, type KindName, marked, obj, plugin, Server, str, type ViewId } from "@earendil-works/p4/v1";
import { plugin as webPlugin } from "@earendil-works/p4/v1/web";

const polls = plugin("@acme/p4-polls");

describe("plugin's names", () => {
	it("declares every name as <package>.<short>", () => {
		const label = { namespace: "@acme/p4-polls", key: "vote", params: [] };
		const Face = polls.interface("ballot", { version: 1, ticks: {} });
		const names = [
			polls.thing("poll", { version: 1, ticks: { vote: { label } } }).name,
			polls.workspace("room", { leaf: false, makers: "people", input: obj({}) }).name,
			Face.name,
			polls.local("store", { version: 1, params: {}, members: { count: int() } }).name,
			polls.remote("tally", { version: 1, params: {}, hostAddress: () => Server(), state: { count: int() } }).name,
			polls.table("votes", { version: 1, columns: { poll: str(), count: int() }, key: ["poll"] }).name,
			polls.job("close", { version: 1, args: obj({}), result: str() }).name,
			polls.document("settings", { version: 1, schema: obj({ open: bool() }), initial: () => ({ open: true }) })
				.name,
			polls.registry<string, string>("parts", { version: 1 }).name,
			polls.columns("refs", { columns: { poll: str() }, key: ["poll"] }).name,
			polls.hostKind("booth").kind,
			polls.mark("voted", bool(), false).name,
			polls.selection("open", { kinds: "all", depth: "here", sort: [] }).name,
			polls.view("results"),
			polls.app("app"),
			polls.entry("ballot-cast").kind,
			polls.kindName("room"),
			polls.id("x"),
		];
		assert.deepEqual(names, [
			"@acme/p4-polls.poll",
			"@acme/p4-polls.room",
			"@acme/p4-polls.ballot",
			"@acme/p4-polls.store",
			"@acme/p4-polls.tally",
			"@acme/p4-polls.votes",
			"@acme/p4-polls.close",
			"@acme/p4-polls.settings",
			"@acme/p4-polls.parts",
			"@acme/p4-polls.refs",
			"@acme/p4-polls.booth",
			"@acme/p4-polls.voted",
			"@acme/p4-polls.open",
			"@acme/p4-polls.results",
			"@acme/p4-polls.app",
			"@acme/p4-polls.ballot-cast",
			"@acme/p4-polls.room",
			"@acme/p4-polls.x",
		]);
		assert.equal(polls.name, "@acme/p4-polls");
		assert.equal(webPlugin("@acme/p4-polls").component<{ readonly id: string }>("chip").name, "@acme/p4-polls.chip");
	});

	it("names its catalog by the package, a second one by <package>.<short>", () => {
		assert.equal(polls.messages({ en: { vote: "Vote" } }).namespace, "@acme/p4-polls");
		assert.equal(polls.messages({ en: { title: "Results" } }, "page").namespace, "@acme/p4-polls.page");
	});

	it("puts a route under /x/<package>/", () => {
		assert.equal(polls.route("export"), "/x/@acme/p4-polls/export");
	});

	it("keeps each name's literal type", () => {
		// Type tests: never run, only checked.
		const _typed = () => {
			const id: "@acme/p4-polls.poll" = polls.id("poll");
			const kind: "@acme/p4-polls.poll" = polls.thing("poll", { version: 1, ticks: {} }).contract.name;
			const view: ViewId = polls.view("results");
			const kindName: KindName = polls.kindName("room");
			const named: "@acme/p4-polls.results" = polls.view("results");
			// @ts-expect-error another short name's type
			const other: "@acme/p4-polls.other" = polls.view("results");
			// @ts-expect-error a view id is a brand: plain text is none
			const plain: ViewId = "@acme/p4-polls.results";
			return [id, kind, view, kindName, named, other, plain];
		};
		assert.equal(typeof _typed, "function");
	});
});

describe("what plugin refuses", () => {
	it("refuses a package name that is no lowercase npm name of Chord's name characters", () => {
		for (const name of ["", "Polls", "@acme", "@acme/", "@Acme/polls", "polls~x", "a:b", ".polls", "_polls", "a b"])
			assert.throws(() => plugin(name), /expected a lowercase npm package name/, name);
		assert.equal(plugin("p4-polls").id("x"), "p4-polls.x");
		assert.equal(plugin("@acme/p4.polls").id("x"), "@acme/p4.polls.x");
	});

	it("refuses the base's p4 and p4.…", () => {
		for (const name of ["p4", "p4.server"]) assert.throws(() => plugin(name), /p4's names are the base's/, name);
	});

	it("refuses a short name holding ., / or @, or other than lowercase letters, digits, _ and -", () => {
		for (const short of ["", "a.b", "a/b", "@a", "A", "a b", "-a", "a~b"])
			assert.throws(() => polls.id(short), /is no short name/, short);
		assert.throws(() => polls.thing("a.b", { version: 1, ticks: {} }), /is no short name/);
		assert.equal(polls.id("a_b-9"), "@acme/p4-polls.a_b-9");
	});

	// Astra should 2, round 1: a name past its wire bound is refused at declaration, never minted unusable.
	it("refuses a view, app or mark name past its wire bound (256), and takes one at it", () => {
		const long = plugin(`@acme/${"a".repeat(208)}`);
		assert.throws(() => long.view(`v${"x".repeat(46)}`), /longer than a view id may be/, "a long view id is refused");
		assert.throws(() => long.app(`v${"x".repeat(46)}`), /longer than a view id may be/);
		assert.equal(long.view(`v${"x".repeat(40)}`).length, 256);
		assert.throws(
			() => long.mark(`m${"x".repeat(46)}`, bool(), false),
			/longer than a mark's name may be/,
			"a long mark name is refused",
		);
		const widest = plugin(`@acme/${"a".repeat(194)}`);
		const read = widest.mark("read", bool(), false);
		assert.doesNotThrow(() =>
			widest.selection("unread", { kinds: "all", where: marked(read, false), depth: "here", sort: [] }),
		);
	});
});
