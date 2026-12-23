// What the page asks of the device (`device.ts`) for several plugins at once: the keys of the innermost focused field,
// told anew at each `hello`, what was shared into the app, and what a browser does without a host. The page's globals are faked (`fake-page.ts`); the hooks run in `device-hooks.test.tsx`.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { Device } from "../device.ts";
import { type PageMessage, readPageMessage } from "../spec/schemas.ts";
import { FakePage } from "./fake-page.ts";

/** Every capability of a phone app. */
const ALL = new Set(["haptic", "share", "keys", "compose"]);

/** An element holding `inner`, as far as the device reads one. */
const element = (...inner: object[]): Element => {
	const self = { contains: (other: unknown) => other === self || inner.includes(other as object) };
	return self as unknown as Element;
};

describe("the device", () => {
	let page: FakePage;
	let device: Device;
	let sent: PageMessage[];
	const send = (message: PageMessage) => {
		assert.equal(readPageMessage(message).kind, "take", JSON.stringify(message));
		sent.push(message);
	};
	const last = (kind: PageMessage["kind"]) => sent.findLast((message) => message.kind === kind);
	const before = new Map<string, PropertyDescriptor | undefined>();
	const global = (name: string, value: unknown) => {
		if (!before.has(name)) before.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
		Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
	};

	beforeEach(() => {
		page = new FakePage();
		global("document", { activeElement: null });
		sent = [];
		device = new Device();
		device.start();
	});

	afterEach(() => {
		device.stop();
		assert.equal(page.listeners("focusin") + page.listeners("focusout"), 0, "nothing followed after a stop");
		page.uninstall();
		for (const [name, value] of before)
			if (value === undefined) Reflect.deleteProperty(globalThis, name);
			else Object.defineProperty(globalThis, name, value);
		before.clear();
	});

	it("asks nothing of a host that names none of its capabilities, the desktop apps", () => {
		device.connect(new Set(["pointer", "signIn", "fileDrag", "route"]), send);
		device.haptic("light");
		device.keyRow({ within: element(), keys: [{ id: "a", label: "a" }], onKey: () => {} });
		device.receive({ kind: "compose", version: 1, id: "a", text: "x" });
		assert.deepEqual(sent, []);
		assert.equal(device.shared(), undefined);
		assert.deepEqual(
			(["haptic", "keys", "share"] as const).map((feature) => device.support(feature)),
			["none", "none", "web"],
		);
	});

	it("plays a haptic only in an answered visit", () => {
		device.haptic("light");
		device.connect(ALL, send);
		device.haptic("success");
		device.disconnect();
		device.haptic("error");
		assert.deepEqual(
			sent.filter(({ kind }) => kind === "haptic"),
			[{ kind: "haptic", version: 1, style: "success" }],
		);
	});

	it("shows the innermost focused element's keys, drops them with the focus, and gives it the tapped key", async () => {
		device.connect(ALL, send);
		const field = {};
		const inner = element(field);
		const outer = element(field, inner);
		const tapped: string[] = [];
		const row = (within: Element, id: string) =>
			device.keyRow({ within, keys: [{ id, label: id }], onKey: (key) => tapped.push(`${id}:${key}`) });
		row(inner, "in");
		row(outer, "out");
		assert.deepEqual(last("keys"), { kind: "keys", version: 1, items: null });
		(document as { activeElement: unknown }).activeElement = field;
		page.dispatch("focusin");
		await Promise.resolve();
		assert.deepEqual(last("keys"), { kind: "keys", version: 1, items: [{ id: "in", label: "in" }] });
		device.disconnect();
		sent = [];
		device.connect(ALL, send);
		assert.deepEqual(
			sent,
			[{ kind: "keys", version: 1, items: [{ id: "in", label: "in" }] }],
			"told a new visit again",
		);
		device.receive({ kind: "key", version: 1, id: "in" });
		device.receive({ kind: "key", version: 1, id: "gone" });
		assert.deepEqual(tapped, ["in:in"]);
		(document as { activeElement: unknown }).activeElement = null;
		page.dispatch("focusout");
		await Promise.resolve();
		assert.deepEqual(last("keys"), { kind: "keys", version: 1, items: null });
	});

	it("holds what was shared in until a composer took it, and tells the host then, again when asked again", () => {
		device.connect(ALL, send);
		let changes = 0;
		device.subscribe(() => changes++);
		const compose = (id: string, text: string) => device.receive({ kind: "compose", version: 1, id, text });
		compose("a", "first");
		compose("b", "second");
		compose("a", "first");
		assert.equal(changes, 2);
		assert.equal(device.shared()?.text, "first");
		device.shared()?.taken();
		assert.deepEqual(last("composed"), { kind: "composed", version: 1, id: "a" });
		assert.equal(device.shared()?.text, "second");
		sent = [];
		compose("a", "first");
		assert.deepEqual(sent, [{ kind: "composed", version: 1, id: "a" }]);
		assert.equal(device.shared()?.text, "second");
	});

	it("drops a share the person discarded in the app, or left by the visit's end, and lets the next one through", () => {
		device.connect(ALL, send);
		const compose = (id: string) => device.receive({ kind: "compose", version: 1, id, text: id });
		const discard = (id: string) => device.receive({ kind: "discard", version: 1, id });
		compose("a");
		compose("b");
		discard("a");
		assert.equal(device.shared()?.id, "b");
		discard("unknown");
		const taken = device.shared();
		taken?.taken();
		discard("b");
		sent = [];
		compose("b");
		assert.deepEqual(sent, [{ kind: "composed", version: 1, id: "b" }], "one a composer has stays taken");
		compose("c");
		const left = device.shared();
		discard("c");
		sent = [];
		left?.taken();
		assert.deepEqual(sent, [], "a discarded share is never said to be in a composer");
		compose("d");
		let changes = 0;
		device.subscribe(() => changes++);
		device.disconnect();
		assert.deepEqual([device.shared(), changes], [undefined, 1]);
	});

	it("gives a shared file its bytes, its name and its type", async () => {
		device.connect(ALL, send);
		const files = [{ name: "note.txt", type: "text/plain", data: "aGVsbG8=" }];
		device.receive({ kind: "compose", version: 1, id: "a", files });
		const file = device.shared()?.files[0];
		assert.deepEqual([file?.name, file?.type, await file?.text()], ["note.txt", "text/plain", "hello"]);
	});

	it("without a host copies what it can't share, and says when the person dismissed the sheet", async () => {
		const copied: string[] = [];
		global("navigator", { clipboard: { writeText: async (text: string) => void copied.push(text) } });
		assert.equal(await device.share({ title: "t", url: "https://pi.example/a" }), "copied");
		assert.deepEqual(copied, ["https://pi.example/a"]);
		global("navigator", { share: () => Promise.reject(new DOMException("", "AbortError")) });
		assert.equal(await device.share({ text: "x" }), "dismissed");
	});
});
