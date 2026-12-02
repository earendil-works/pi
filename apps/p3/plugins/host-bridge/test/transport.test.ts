// The framed transport's own rules (`transport.ts`), in Node with a parent of another origin standing in for the shell's
// window (its location unreadable, its `postMessage` recorded), as Astra's reproduction of review round 1 ran it. What
// the browser does with them is `framed.test.ts`'s; these are the rules a page cannot show apart.
//
// Before the shell's origin is known: `hello` goes for any origin, other messages wait (the latest of each kind) and go
// once a valid message fixed the origin; a `bye` goes nowhere and clears what waits; a `hello` starts over, clearing it
// too; a document hidden and restored never says the first visit's `bye` after its next `hello`. The departure
// port: the one a valid `show` transferred, the latest only (the one before closed), never one of another message or
// of an invalid one; `depart` says `bye` there and only there, nothing without one; the transport's stop closes it.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { CHANNEL, type HostMessage, type PageMessage, VERSION } from "../bridge.ts";
import { hostTransport, type Transport } from "../transport.ts";

/** The shell's origin. */
const SHELL = "https://shell.test";

/** A `show` as the shell sends it. */
const SHOW: HostMessage = {
	kind: "show",
	version: VERSION,
	sequence: 1,
	safeAreas: {
		insets: { top: 0, right: 0, bottom: 0, left: 0 },
		titlebarArea: { x: 0, y: 0, width: 800, height: 0 },
		regions: [],
	},
};

/** A port standing in for a transferred `MessagePort`: what was posted on it, and whether it was closed. */
class Port {
	readonly posted: unknown[] = [];
	closed = false;

	postMessage(message: unknown): void {
		this.posted.push(message);
	}

	close(): void {
		this.closed = true;
	}
}

describe("the framed transport", () => {
	/** What the page posted to its parent: each message's kind and the origin it was posted for. */
	let sent: { kind: PageMessage["kind"]; to: string }[];
	let parent: object;
	let listener: ((event: unknown) => void) | undefined;
	let transport: Extract<Transport, { kind: "framed" }>;
	let stop: () => void;

	beforeEach(() => {
		sent = [];
		parent = {
			get location(): never {
				throw new Error("another origin");
			},
			postMessage: (framed: { message: PageMessage }, to: string) =>
				void sent.push({ kind: framed.message.kind, to }),
		};
		Object.assign(globalThis, {
			window: { parent },
			addEventListener: (_type: string, added: (event: unknown) => void) => {
				listener = added;
			},
			removeEventListener: () => {
				listener = undefined;
			},
		});
		const made = hostTransport();
		assert.equal(made?.kind, "framed");
		transport = made as Extract<Transport, { kind: "framed" }>;
		// Every message the shell sends here is valid but those marked invalid.
		stop = transport.listen((message) => {
			const host = message as HostMessage & { invalid?: true };
			return host.invalid === true ? undefined : host;
		});
	});

	afterEach(() => {
		stop();
		for (const name of ["window", "addEventListener", "removeEventListener"])
			Reflect.deleteProperty(globalThis, name);
	});

	/** The page's message of `kind`. */
	const message = (kind: "hello" | "bye" | "appearance" | "route"): PageMessage => {
		switch (kind) {
			case "appearance":
				return { kind, version: VERSION, preference: "system" };
			case "route":
				return { kind, version: VERSION, key: "/me", title: "Pi" };
			default:
				return { kind, version: VERSION };
		}
	};

	/** The shell posts `host` with `ports`, in the envelope. */
	const receive = (host: object, ports: Port[] = []) =>
		listener?.({ source: parent, origin: SHELL, data: { channel: CHANNEL, message: host }, ports });

	it("lets messages wait for the shell's origin, says hello for any, and sends what waited once it is known", () => {
		for (const kind of ["hello", "appearance", "route"] as const) transport.send(message(kind));
		assert.deepEqual(sent, [{ kind: "hello", to: "*" }]);
		receive(SHOW);
		assert.deepEqual(sent, [
			{ kind: "hello", to: "*" },
			{ kind: "appearance", to: SHELL },
			{ kind: "route", to: SHELL },
		]);
	});

	it("never lets a bye wait: one before the origin goes nowhere and clears what waits", () => {
		for (const kind of ["hello", "appearance", "route", "bye"] as const) transport.send(message(kind));
		receive(SHOW);
		assert.deepEqual(sent, [{ kind: "hello", to: "*" }]);
	});

	it("starts over at a hello: what waited before it never goes", () => {
		for (const kind of ["hello", "appearance", "hello", "route"] as const) transport.send(message(kind));
		receive(SHOW);
		assert.deepEqual(
			sent.map(({ kind }) => kind),
			["hello", "hello", "route"],
		);
	});

	it("never says a restored document's first visit's bye after its next hello", () => {
		// Astra, review round 1 (`restored.mjs`): hidden after hello, before the first show, then restored.
		for (const kind of ["hello", "appearance", "route", "bye", "hello", "appearance", "route"] as const)
			transport.send(message(kind));
		receive(SHOW);
		assert.deepEqual(
			sent.map(({ kind }) => kind),
			["hello", "hello", "appearance", "route"],
		);
	});

	it("keeps the latest show's port as the departure port, says bye there only, and closes it at the stop", () => {
		transport.depart();
		assert.deepEqual(sent, [], "nothing before a show's port");
		const first = new Port();
		const second = new Port();
		receive(SHOW, [first]);
		receive({ ...SHOW, kind: "safe-areas", sequence: 2 }, [new Port()]);
		receive({ ...SHOW, sequence: 3, invalid: true }, [new Port()]);
		transport.depart();
		assert.deepEqual(first.posted, [{ channel: CHANNEL, message: { kind: "bye", version: VERSION } }]);
		receive({ ...SHOW, sequence: 4 }, [second]);
		assert.equal(first.closed, true);
		transport.depart();
		assert.equal(first.posted.length, 1);
		assert.equal(second.posted.length, 1);
		assert.deepEqual(sent, [], "never through the window");
		stop();
		assert.equal(second.closed, true);
	});
});
