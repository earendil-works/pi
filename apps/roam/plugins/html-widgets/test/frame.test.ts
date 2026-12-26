// A version as its frame loads it (`frame.ts`) and the widget route serving it (`server.ts`) on a real server: the bridge
// goes at the top of the head, else after the doctype, else first, the stored HTML otherwise unchanged, and says the
// widget's own address as `widget` in an error (one error, one text, however often the widget opens); `frame` answers
// a one-time address of the version for the calling person's sign-in (refused without one, and for a version the widget
// doesn't have); the route answers the framed HTML under the widget's own CSP (sandboxed with scripts, no same origin,
// framed only by the Pi's page, and by the Radius shell around it when a relay names one), once per address, 403 for a
// person without Read and 400 for a malformed address. The bridge says when it listens, runs the code its parent
// sends (from its parent only) and posts the answer as JSON; `pi.send` posts a value and settles as its parent says;
// `pi.download` posts a file as it is and answers what its parent says of it;
// `pi.presence` hands its watchers who has the widget open (once its parent posted it) and sends this frame's value at most every 100 ms, the latest
// winning, refusing one past 4 KiB of JSON; `pi.state` queues what the widget asks until its module comes, then hands
// it over. Only the route needs a server. Those cases share one: each makes its own widget and people and changes
// only their grants.

import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { createContext, runInContext } from "node:vm";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	isChordError,
	type PiRoamPrincipal,
	type Reference,
	type SignInId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { person, type TestServer, testServer, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { RELAY_HEADER, SECRET, SHELL } from "../../../test/plugins/relay-probe/server.ts";
import { signInBuiltIns } from "../../../test/support.ts";
import { BY, type Person } from "../../../test/things/kind-server.ts";
import { eventually } from "../../../test/until.ts";
import { PRESENCE_MAX, SEND_MAX, type WidgetId, WidgetKind } from "../contract.ts";
import { framedPage } from "../frame.ts";
import { framePath, STATE_GLOBAL } from "../own.ts";
import { STATE_SCRIPT } from "../state-bridge.generated.ts";

/** The bridge's script tag's start, as `framedPage` writes it. */
const BRIDGE = "<script>(() => {";

describe("framedPage", () => {
	it("puts the bridge right after a leading doctype, else first, leaving the rest as stored", () => {
		const withHead = '<!doctype html><html><head lang="en"><title>t</title></head><body>b</body></html>';
		assert.ok(framedPage(withHead).startsWith(`<!doctype html>${BRIDGE}`));
		assert.ok(framedPage(withHead).endsWith(`</script>${withHead.slice("<!doctype html>".length)}`));
		assert.ok(framedPage("<!DOCTYPE html>\n<p>x</p>").startsWith(`<!DOCTYPE html>${BRIDGE}`));
		assert.ok(
			framedPage("<!-- a note -->\n<!doctype html><p>x</p>").startsWith(`<!-- a note -->\n<!doctype html>${BRIDGE}`),
		);
		assert.ok(framedPage("<p>x</p>").startsWith(BRIDGE));
		assert.ok(framedPage("<p>x</p>").endsWith("</script><p>x</p>"));
	});

	it("never puts it inside the widget's own markup: a `<head>` in a comment or an attribute is no place", () => {
		const commented = "<!doctype html><!-- <head> --><html><head><title>t</title></head></html>";
		assert.ok(framedPage(commented).startsWith(`<!doctype html>${BRIDGE}`));
		assert.ok(framedPage(commented).endsWith("</script><!-- <head> --><html><head><title>t</title></head></html>"));
		const quoted = '<html><head data-x=">"><title>t</title></head></html>';
		assert.ok(framedPage(quoted).startsWith(BRIDGE));
		assert.ok(framedPage(quoted).endsWith(`</script>${quoted}`));
	});
});

/**
 * What the bridge posts when widget `href` throws an error with `stack` once: it runs as a framed widget runs it, in a
 * context of its own (its own `Error`, as a widget has), its parent stubbed.
 */
function postedFor(href: string, stack: string): readonly { readonly kind: string; readonly text?: string }[] {
	const posted: { kind: string; text?: string }[] = [];
	const listeners = new Map<string, (event: object) => void>();
	const script = /<script>([\s\S]*?)<\/script>/.exec(framedPage("<head></head>"))?.[1] ?? "";
	const widget = createContext({
		location: { href },
		parent: { postMessage: (message: { kind: string; text?: string }) => posted.push(message) },
		console: { error: () => {} },
		addEventListener: (type: string, listener: (event: object) => void) => listeners.set(type, listener),
		document: { readyState: "complete", documentElement: null, body: null },
		ResizeObserver: class {},
		stack,
	});
	runInContext(script, widget);
	const error: unknown = runInContext("Object.assign(new Error('drawChart is not defined'), { stack })", widget);
	listeners.get("error")?.({ error, message: "drawChart is not defined", filename: href, lineno: 62, colno: 5 });
	return posted.filter(({ kind }) => kind === "error");
}

describe("the bridge", () => {
	it("says the widget's own address as `widget`: one error is one text however often the widget is opened", () => {
		const first = "http://127.0.0.1:55101/x/pi.html-widgets/frame/w/p/2?token=one";
		const second = "http://127.0.0.1:55101/x/pi.html-widgets/frame/w/p/2?token=two";
		const stack = (href: string) => `ReferenceError: drawChart is not defined\n    at ${href}:62:5`;
		const [a] = postedFor(first, stack(first));
		const [b] = postedFor(second, stack(second));
		assert.equal(a?.text, b?.text);
		assert.match(a?.text ?? "", /at widget:62:5/);
		assert.doesNotMatch(a?.text ?? "", /token=/);
	});
});

/**
 * The bridge running as a framed widget runs it, in a context of its own, its parent stubbed and its clock the test's:
 * what it posts, a way to post to it, and the clock's `advance`, which runs the timers due by then in order.
 */
function bridgeIn() {
	const posted: Record<string, unknown>[] = [];
	const listeners = new Map<string, (event: object) => void>();
	const parent = { postMessage: (message: Record<string, unknown>) => posted.push(message) };
	const script = /<script>([\s\S]*?)<\/script>/.exec(framedPage("<head></head>"))?.[1] ?? "";
	let now = 1_000_000;
	const timers: { at: number; run: () => void }[] = [];
	const widget = createContext({
		location: { href: "http://127.0.0.1/x/pi.html-widgets/frame/w/p/1?token=t" },
		parent,
		console: { error: () => {} },
		addEventListener: (type: string, listener: (event: object) => void) => listeners.set(type, listener),
		document: { readyState: "complete", documentElement: null, body: null },
		ResizeObserver: class {},
		Date: { now: () => now },
		setTimeout: (run: () => void, ms: number) => timers.push({ at: now + ms, run }),
		Blob,
	});
	runInContext(script, widget);
	return {
		posted,
		widget,
		/** Posts `data` to the bridge from `source` (its parent unless given). */
		post: (data: object, source: object = parent) => listeners.get("message")?.({ source, data }),
		/** Moves the clock on by `ms`, running each timer due by then, the earliest first. */
		advance: (ms: number) => {
			now += ms;
			for (;;) {
				const due = timers.filter(({ at }) => at <= now).sort((a, b) => a.at - b.at)[0];
				if (due === undefined) return;
				timers.splice(timers.indexOf(due), 1);
				due.run();
			}
		},
	};
}

/** Lets the bridge's async work run. */
const settled = () => new Promise((resolve) => setImmediate(resolve));

describe("the bridge's calls", () => {
	it("says it listens, runs the code its parent sends as an async function's body, and posts its answer as JSON", async () => {
		const bridge = bridgeIn();
		assert.ok(bridge.posted.some(({ kind }) => kind === "ready"));
		bridge.post({ channel: "pi.html-widgets", kind: "run", id: "a", code: "return { n: 1 + 1 }" });
		bridge.post({ channel: "pi.html-widgets", kind: "run", id: "b", code: "throw new Error('nope')" });
		// Another window's message (the widget's own iframe, a script of the widget) runs nothing.
		bridge.post({ channel: "pi.html-widgets", kind: "run", id: "c", code: "return 1" }, {});
		await settled();
		const answers = bridge.posted.filter(({ kind }) => kind === "answer");
		// A copy: the bridge made it in its own context, whose objects have their own prototypes.
		assert.deepEqual(
			{ ...answers[0] },
			{ channel: "pi.html-widgets", kind: "answer", id: "a", ok: true, json: '{"n":2}' },
		);
		assert.deepEqual([answers[1]?.id, answers[1]?.ok], ["b", false]);
		assert.match(String(answers[1]?.error), /nope/);
		assert.equal(answers.length, 2);
	});

	it("gives the widget pi.send: posts the value as JSON, settles as its parent says it was delivered", async () => {
		const bridge = bridgeIn();
		const sent = runInContext("pi.send({ picked: ['a'] })", bridge.widget) as Promise<void>;
		const send = bridge.posted.find(({ kind }) => kind === "send");
		assert.equal(send?.json, '{"picked":["a"]}');
		bridge.post({ channel: "pi.html-widgets", kind: "sent", id: send?.id, ok: true });
		await sent;
		const refused = runInContext("pi.send(1)", bridge.widget) as Promise<void>;
		const second = bridge.posted.filter(({ kind }) => kind === "send")[1];
		bridge.post({ channel: "pi.html-widgets", kind: "sent", id: second?.id, ok: false, error: "no session" });
		await assert.rejects(refused, /no session/);
		// A value past SEND_MAX is refused at once: nothing posted, nothing left waiting.
		const sends = bridge.posted.filter(({ kind }) => kind === "send").length;
		const long = runInContext(`pi.send("x".repeat(${SEND_MAX}))`, bridge.widget) as Promise<void>;
		await assert.rejects(long, /at most/);
		assert.equal(bridge.posted.filter(({ kind }) => kind === "send").length, sends);
	});
});

describe("pi.download", () => {
	it("posts the file itself with its name, and answers whether the person saved it, or rejects with why not asked", async () => {
		const bridge = bridgeIn();
		const downloads = () => bridge.posted.filter(({ kind }) => kind === "download");
		runInContext(
			'globalThis.file = new Blob(["a,b"]); globalThis.ask = () => pi.download(file, "t.csv")',
			bridge.widget,
		);
		const ask = () => runInContext("ask()", bridge.widget) as Promise<boolean>;
		const answered = (outcome: object, source?: object) =>
			bridge.post(
				{ channel: "pi.html-widgets", kind: "downloaded", id: downloads().at(-1)?.id, ...outcome },
				source,
			);
		const first = ask();
		assert.equal(downloads()[0]?.name, "t.csv");
		assert.equal(downloads()[0]?.file, runInContext("file", bridge.widget), "the Blob, not a copy of its bytes");
		// Another window's answer settles nothing.
		answered({ ok: true, saved: false }, {});
		answered({ ok: true, saved: true });
		assert.equal(await first, true);
		const second = ask();
		answered({ ok: true, saved: false });
		assert.equal(await second, false, "cancelled");
		const third = ask();
		answered({ ok: false, error: "another file waits" });
		await assert.rejects(third, /another file waits/);
	});

	it("rejects anything but a Blob and a string at once, posting nothing", async () => {
		const bridge = bridgeIn();
		await assert.rejects(
			runInContext('pi.download("text", "t.txt")', bridge.widget) as Promise<boolean>,
			/not a Blob/,
		);
		await assert.rejects(
			runInContext("pi.download(new Blob([]))", bridge.widget) as Promise<boolean>,
			/not a string/,
		);
		assert.equal(bridge.posted.filter(({ kind }) => kind === "download").length, 0);
	});
});

/** The live values the bridge sent (`presence-set`), as JSON text. */
const presenceSent = (bridge: ReturnType<typeof bridgeIn>) =>
	bridge.posted.filter(({ kind }) => kind === "presence-set").map(({ json }) => json);

describe("pi.presence", () => {
	it("sends this frame's value at most every 100 ms, the latest winning; `undefined` as `null`", () => {
		const bridge = bridgeIn();
		runInContext("pi.presence.set({ x: 1 })", bridge.widget);
		assert.deepEqual(presenceSent(bridge), [], "sent by its timer, not in the call");
		bridge.advance(0);
		assert.deepEqual(presenceSent(bridge), ['{"x":1}'], "the first at once: none sent before");
		bridge.advance(20);
		runInContext("pi.presence.set(2); pi.presence.set(3)", bridge.widget);
		bridge.advance(79);
		assert.deepEqual(presenceSent(bridge), ['{"x":1}'], "within 100 ms of the last: held");
		bridge.advance(1);
		assert.deepEqual(presenceSent(bridge), ['{"x":1}', "3"], "the latest, once");
		runInContext("pi.presence.set(undefined)", bridge.widget);
		bridge.advance(100);
		assert.deepEqual(presenceSent(bridge), ['{"x":1}', "3", "null"]);
	});

	it("refuses a value past 4 KiB of JSON at once, sending nothing", () => {
		const bridge = bridgeIn();
		assert.throws(() => runInContext(`pi.presence.set("x".repeat(${PRESENCE_MAX}))`, bridge.widget), /at most 4096/);
		bridge.advance(1_000);
		assert.deepEqual(presenceSent(bridge), []);
		runInContext(`pi.presence.set("x".repeat(${PRESENCE_MAX - 2}))`, bridge.widget);
		bridge.advance(0);
		assert.equal(presenceSent(bridge).length, 1, "exactly 4096 characters: sent");
	});

	// Astra, review round 3: `watch` called its watcher at once with nobody before the view posted anyone.
	it("hands its watchers who has the widget open once its parent posted them, then at each change; `me` is this frame", () => {
		const bridge = bridgeIn();
		const people = [
			{ frame: "f1", name: "Ann", person: "ann", me: true, since: 1, visible: true, value: null },
			{ frame: "f2", name: "Bo", person: "bo", me: false, since: 2, visible: false, value: { cursor: [1, 2] } },
		];
		runInContext(
			"globalThis.seen = []; pi.presence.watch((people) => seen.push(people.map((one) => one.frame)))",
			bridge.widget,
		);
		bridge.post({ channel: "pi.html-widgets", kind: "presence", people });
		// Another window's list changes nothing.
		bridge.post({ channel: "pi.html-widgets", kind: "presence", people: [] }, {});
		assert.deepEqual(JSON.parse(runInContext("JSON.stringify(seen)", bridge.widget)), [["f1", "f2"]]);
		runInContext("pi.presence.watch((people) => seen.push(people.length))", bridge.widget);
		assert.deepEqual(
			JSON.parse(runInContext("JSON.stringify(seen)", bridge.widget)),
			[["f1", "f2"], 2],
			"at once now",
		);
		assert.equal(runInContext("pi.presence.me.name", bridge.widget), "Ann");
		assert.equal(runInContext("pi.presence.people.length", bridge.widget), 2);
	});
});

describe("pi.state in the bridge", () => {
	it("queues the widget's watches and changes until its module comes, then hands them over", async () => {
		const bridge = bridgeIn();
		runInContext(
			"globalThis.seen = []; pi.state.watch((state) => seen.push(JSON.stringify(state))); globalThis.changed = pi.state.change((draft) => { draft.n = 1; });",
			bridge.widget,
		);
		assert.equal(runInContext("pi.state.value", bridge.widget), undefined);
		bridge.post({ channel: "pi.html-widgets", kind: "state-module", code: STATE_SCRIPT });
		assert.equal(runInContext(`typeof globalThis.${STATE_GLOBAL}`, bridge.widget), "undefined", "its factory taken");
		bridge.post({ channel: "pi.html-widgets", kind: "state", value: { m: 0 }, revision: 3 });
		// The queued change runs once the state loaded: drawn, then posted.
		await eventually(
			async () => bridge.posted.find(({ kind }) => kind === "change"),
			(change) => change !== undefined,
		);
		const change = bridge.posted.find(({ kind }) => kind === "change");
		assert.deepEqual(JSON.parse(JSON.stringify(change?.ops)), [["s", ["n"], 1]]);
		assert.deepEqual(JSON.parse(runInContext("JSON.stringify(seen)", bridge.widget)), ['{"m":0}', '{"m":0,"n":1}']);
		bridge.post({ channel: "pi.html-widgets", kind: "changed", id: change?.id, ok: true, revision: 4 });
		await (runInContext("changed", bridge.widget) as Promise<void>);
		assert.equal(runInContext("pi.state.pending", bridge.widget), 0);
	});
});

/** A test relay framed by a shell, as the Radius plugin's relay is (`test/plugins/relay-probe`). */
const RELAY_PROBE = fileURLToPath(new URL("../../../test/plugins/relay-probe/", import.meta.url));

let server: TestServer;
let pi: WorkspaceId;
let widget: WidgetId;

/** A widget's HTML. */
const HTML = "<!doctype html><html><head></head><body><p>hi</p></body></html>";

/** `who` with a real sign-in of the sign-in plugin's (a one-time address signs in as one). */
async function signedIn(who: Person): Promise<Person & { readonly signIn: SignInId }> {
	const { signIn } = await server.host.root(
		async (ctx) =>
			(await ctx.get(SignIns, {})).issue(
				{
					person: who.person,
					name: who.name,
					provider: "test",
					subject: who.person,
					label: "test",
					kind: "browser",
				},
				ctx,
			),
		context,
	);
	return { ...who, signIn };
}

/** Runs `fn` with the widget held in Pi as `who` on the server. */
function as<T>(
	who: PiRoamPrincipal,
	fn: (ref: Reference<typeof WidgetKind.contract>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
) {
	return server.host.root(
		async (ctx) => fn(await ctx.get(WidgetKind.contract, { workspace: pi, thing: widget }), ctx),
		context,
		{
			principal: who,
		},
	);
}

/** A GET of `path` on the server. */
const get = (path: string, headers: Record<string, string> = {}) =>
	fetch(`http://127.0.0.1:${server.port}${path}`, { headers });

describe("the widget route", () => {
	before(async () => {
		const leaveOut = signInBuiltIns("html-widgets");
		server = await testServer({ plugins: [RELAY_PROBE], leaveOut, bases: "installed" }, context);
		pi = (await thingsStore(server.host, context)).pi;
	});

	after(async () => {
		await server?.close(context);
		assert.deepEqual(server.errors, []);
	});

	beforeEach(async () => {
		await server.host.root(async (ctx) => {
			const things = await ctx.get(Things, {});
			widget = (
				await makeThing(things, WidgetKind, { workspace: pi, name: "Chart", input: { html: HTML }, by: BY }, ctx)
			).thing;
		}, context);
	});

	it("serves a version framed, sandboxed with scripts under its own CSP, once per address", async () => {
		const ann = await signedIn(await person(server, { name: "Ann", in: [pi] }, context));
		const { version, url } = await as(ann, (ref, ctx) => ref.frame!({}, ctx));
		assert.equal(version, 1);
		assert.ok(url.startsWith(framePath(pi, widget, 1)));
		const shown = await get(url);
		assert.equal(shown.status, 200);
		assert.equal(await shown.text(), framedPage(HTML));
		const csp = shown.headers.get("content-security-policy") ?? "";
		assert.match(csp, /(^|; )default-src 'none'(;|$)/);
		assert.match(csp, /(^|; )sandbox allow-scripts allow-modals(;|$)/);
		assert.doesNotMatch(csp, /allow-same-origin/, "an origin of its own");
		assert.match(csp, /(^|; )frame-ancestors 'self'(;|$)/);
		assert.equal(shown.headers.get("x-frame-options"), "SAMEORIGIN");
		assert.equal((await get(url)).status, 401, "used up");
	});

	it("names a relay's shell in frame-ancestors, since every ancestor is checked; no X-Frame-Options then", async () => {
		const ann = await signedIn(await person(server, { name: "Ann", in: [pi] }, context));
		const { url } = await as(ann, (ref, ctx) => ref.frame!({}, ctx));
		const relayed = await get(url, { "x-forwarded-for": "203.0.113.9", [RELAY_HEADER]: SECRET });
		assert.equal(relayed.status, 200);
		const csp = relayed.headers.get("content-security-policy") ?? "";
		assert.match(csp, new RegExp(`(^|; )frame-ancestors 'self' ${SHELL}(;|$)`));
		assert.match(csp, /(^|; )sandbox allow-scripts allow-modals(;|$)/);
		assert.equal(relayed.headers.get("x-frame-options"), null, "frame-ancestors alone speaks");
	});

	it("refuses a frame to a caller without a sign-in, and for a version the widget doesn't have", async () => {
		const ann = await person(server, { name: "Ann", in: [pi] }, context);
		await assert.rejects(
			as(ann, (ref, ctx) => ref.frame!({}, ctx)),
			(error) => isChordError(error) && error.code === "forbidden",
		);
		const signed = await signedIn(ann);
		await assert.rejects(
			as(signed, (ref, ctx) => ref.frame!({ version: 2 }, ctx)),
			(error) => isChordError(error) && error.code === "invalid",
		);
	});

	it("answers 403 to a person who lost Read, and 400 to a malformed address", async () => {
		const ann = await signedIn(await person(server, { name: "Ann", in: [pi] }, context));
		const { url } = await as(ann, (ref, ctx) => ref.frame!({}, ctx));
		await server.host.root(async (ctx) => {
			const things = await thingsStore(server.host, ctx);
			const party = { kind: "person", person: ann.person } as const;
			await things.setRole({ workspace: pi, thing: widget, party, role: "none", source: BY, by: BY }, ctx);
		}, context);
		assert.equal((await get(url)).status, 403);
		// An address signed in for a malformed path: the route's own check answers.
		const bo = await signedIn(await person(server, { name: "Bo", in: [pi] }, context));
		const malformed = await server.host.root(
			async (ctx) =>
				(await ctx.get(SignIns, {})).urlToken({ signIn: bo.signIn, path: `${framePath(pi, widget, 1)}x` }, ctx),
			context,
		);
		assert.equal((await get(malformed.url)).status, 400);
	});
});
