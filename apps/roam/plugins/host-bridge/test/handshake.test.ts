// The handshake both pages speak (`handshake.ts`), in Node on a fake page (`fake-page.ts`) and a fake transport: the
// paint rule for `ready`, the visit and its numbers, and the stop. The browser suites check the same rule end to end.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { Handshake, type HandshakeHooks, type NumberedHello, type NumberedValues } from "../handshake.ts";
import type { PageMessage } from "../spec/schemas.ts";
import type { Reader, Transport } from "../transport.ts";
import { FakePage } from "./fake-page.ts";
import { HELLO, ready } from "./page-messages.ts";

type Pointer = { readonly kind: "pointer" };
type Message = NumberedHello | NumberedValues | Pointer;

/** A transport that records what the page sends and hands it what the test's host says. */
class FakeTransport implements Transport {
	readonly sent: PageMessage[] = [];
	departed = 0;
	arrived = 0;
	#host: ((value: unknown) => void) | undefined;

	send(message: PageMessage): void {
		this.sent.push(message);
	}

	depart(): void {
		this.departed++;
	}

	arrive(): void {
		this.arrived++;
	}

	listen<M extends { readonly kind: string }>(
		read: Reader<M>,
		received: (message: M, origin: string | undefined) => void,
	): () => void {
		this.#host = (value) => {
			const message = read(value);
			if (message !== undefined) received(message, undefined);
		};
		return () => {
			this.#host = undefined;
		};
	}

	/** The host sends `message`. */
	host(message: Message): void {
		this.#host?.(message);
	}
}

/** The test's messages as they are: the reader of a bridge is not what is tested here. */
const read: Reader<Message> = (value) => value as Message;

const hello = (sequence: number): NumberedHello => ({ kind: "hello", sequence });
const values = (sequence: number): NumberedValues => ({ kind: "values", sequence });

describe("the handshake", () => {
	let page: FakePage;
	let transport: FakeTransport;
	/** What reached the bridge's hooks, in order. */
	let heard: string[];
	let handshake: Handshake<NumberedHello, NumberedValues, Pointer>;

	/** The hooks of a bridge that applies the values it gets (the signed-in page's), each recording what it got. */
	const HOOKS: HandshakeHooks<NumberedHello, NumberedValues, Pointer> = {
		values: (message) => void heard.push(`${message.kind}'s values ${message.sequence}`),
		hello: (message) => void heard.push(`hello ${message.sequence}`),
		capability: (message) => void heard.push(message.kind),
		ended: () => void heard.push("ended"),
	};

	beforeEach(() => {
		page = new FakePage();
		transport = new FakeTransport();
		heard = [];
		handshake = new Handshake<NumberedHello, NumberedValues, Pointer>(transport, read, HOOKS);
	});

	afterEach(() => {
		handshake.stop();
		page.uninstall();
	});

	/** The page's messages after its first `hello`. */
	const after = () => transport.sent.slice(1);

	/** The page rendered: its first content on screen and the frame after it. */
	const rendered = async () => {
		page.paint();
		await page.frames(1);
	};

	describe("the paint rule", () => {
		it("says hello at once, and answers ready only once the first content was on screen, with the hello's number", async () => {
			assert.deepEqual(transport.sent, [HELLO]);
			transport.host(hello(1));
			await page.frames(3);
			assert.deepEqual(after(), [], "no ready over an empty page");
			await rendered();
			assert.deepEqual(after(), [ready(1)]);
		});

		it("answers two frames after the hello, not before, on a page rendered long ago", async () => {
			await rendered();
			transport.host(hello(1));
			await page.frames(1);
			assert.deepEqual(after(), [], "no ready before the second frame");
			await page.frames(1);
			assert.deepEqual(after(), [ready(1)]);
		});

		it("gives hellos close together one ready, for the latest", async () => {
			await rendered();
			transport.host(hello(1));
			await page.frames(1);
			transport.host(hello(2));
			await page.frames(4);
			assert.deepEqual(after(), [ready(2)], "one ready for hellos close together");
		});

		it("holds an owed ready two frames after values applied, not after values the bridge does not apply", async () => {
			await rendered();
			transport.host(hello(1));
			await page.frames(1);
			transport.host(values(2));
			await page.frames(1);
			assert.deepEqual(after(), [], "the applied values' frame first");
			await page.frames(1);
			assert.deepEqual(after(), [ready(2)]);
			// A bridge that applies no values (the signed-out page's): its ready waits for nothing more.
			handshake.stop();
			transport = new FakeTransport();
			const { values: _, ...hooks } = HOOKS;
			handshake = new Handshake<NumberedHello, NumberedValues, Pointer>(transport, read, hooks);
			transport.host(hello(3));
			await page.frames(1);
			transport.host(values(4));
			await page.frames(1);
			assert.deepEqual(after(), [ready(4)], "values not applied hold no ready");
		});
	});

	describe("the visit", () => {
		it("reports only the latest preference when answered and greets with it on restore", () => {
			handshake.setAppearance("light");
			handshake.setAppearance("dark");
			assert.deepEqual(after(), [], "nothing sent before the host answers");
			transport.host(hello(1));
			handshake.setAppearance("dark");
			transport.host(hello(2));
			const dark = { kind: "appearance", version: 1, preference: "dark" };
			assert.deepEqual(after(), [dark], "one appearance for a changed preference");
			page.hide();
			handshake.setAppearance("light");
			assert.deepEqual(after(), [dark], "nothing sent while hidden");
			page.restore();
			transport.host(hello(3));
			assert.deepEqual(after(), [dark, { ...HELLO, appearance: "light" }]);
			handshake.stop();
			handshake.setAppearance("system");
			assert.deepEqual(after().at(-1), { kind: "bye", version: 1 });
		});

		it("counts values before its hello for nothing", async () => {
			await rendered();
			transport.host(values(5));
			transport.host(hello(1));
			await page.frames(2);
			assert.deepEqual(heard, ["hello's values 1", "hello 1"], "values before the hello reach no bridge");
			assert.deepEqual(after(), [ready(1)]);
		});

		it("hands the bridge only values newer than the page's, and ready says the latest number", async () => {
			await rendered();
			transport.host(hello(1));
			transport.host(values(3));
			transport.host(values(2));
			await page.frames(2);
			assert.deepEqual(heard, ["hello's values 1", "hello 1", "values's values 3"]);
			assert.deepEqual(after(), [ready(3)]);
		});

		it("hands the bridge the latest hello though its values are stale, and ready keeps the newer number", async () => {
			await rendered();
			transport.host(hello(1));
			transport.host(values(5));
			transport.host(hello(2));
			await page.frames(2);
			assert.deepEqual(after(), [ready(5)], "a stale hello's ready says the newer 5");
			assert.deepEqual(heard, ["hello's values 1", "hello 1", "values's values 5", "hello 2"]);
		});

		it("hands the bridge newer values before the hello that brings them", async () => {
			transport.host(hello(1));
			transport.host(hello(1));
			assert.deepEqual(heard, ["hello's values 1", "hello 1", "hello 1"], "a hello's newer values come first");
		});

		it("hands the bridge a capability's message only while answered", async () => {
			transport.host({ kind: "pointer" });
			transport.host(hello(1));
			transport.host({ kind: "pointer" });
			page.hide();
			transport.host({ kind: "pointer" });
			assert.deepEqual(
				heard,
				["hello's values 1", "hello 1", "pointer", "ended"],
				"a capability only while answered",
			);
		});

		it("ends when the document is hidden, its owed ready dropped; restored, says hello again and keeps the highest number", async () => {
			await rendered();
			transport.host(hello(1));
			transport.host(values(7));
			page.hide();
			assert.equal(transport.departed, 1, "bye on the departure");
			await page.frames(3);
			assert.deepEqual(after(), [], "no ready of the ended visit");
			page.restore();
			assert.equal(transport.arrived, 1, "the transport takes messages again");
			await page.frames(3);
			assert.deepEqual(after(), [HELLO], "only hello until the host answers");
			transport.host(hello(3));
			await page.frames(2);
			assert.deepEqual(after(), [HELLO, ready(7)]);
			assert.deepEqual(heard, ["hello's values 1", "hello 1", "values's values 7", "ended", "hello 3"]);
		});
	});

	describe("the stop", () => {
		it("says bye, drops the owed ready and takes nothing more", async () => {
			await rendered();
			transport.host(hello(1));
			handshake.stop();
			await page.frames(3);
			transport.host(hello(2));
			assert.deepEqual(after(), [{ kind: "bye", version: 1 }]);
			assert.deepEqual(heard, ["hello's values 1", "hello 1", "ended"]);
			assert.equal(page.listeners("pagehide"), 0);
			assert.equal(page.listeners("pageshow"), 0);
		});
	});
});
