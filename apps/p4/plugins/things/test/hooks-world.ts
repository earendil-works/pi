// The page hooks' browser tests' world (`thing-page.test.ts`, `names.test.ts`, `texts.test.ts`,
// `contract.web.test.ts`, `test/web.test.ts`, the notes rows in `plugins/notes/test/notes-view.test.ts`): a test server
// with the hooks probe (`test/plugins/hooks-probe/`) and the things fixtures (`Locate` for `ThingPart`), the chrome left
// out; a workspace Team right below Pi with the page's person, Anna, put in, and Secret beside it, which she is not in.
// It records every frame the page's links send (as bytes, from the first document on) and can hold back the frames
// from the first one naming a text until the test lets them go (`gate`, `release`): a hold so held stays loading on the
// page for as long as the test needs, with no timing of its own. The hooks are logic, so the world runs at one look
// (DESKTOP, light) unless a case names another (testing.md, "Every case").

import assert from "node:assert/strict";
import {
	type Context,
	BACKGROUND_CONTEXT as context,
	type LocateAnswer,
	type Reference,
	type Source,
} from "@earendil-works/p4/v1";
import { ServerRuntime, SignIns } from "@earendil-works/p4/v1/server";
import { DESKTOP, type OpenedPage, openPage, type Viewport } from "@earendil-works/p4/v1/testing";
import { BellKind } from "../../../test/plugins/hooks-probe/contract.ts";
import { Fixtures } from "../../../test/plugins/things-fixtures/contract.ts";
import { ThingsStore } from "../contract.server.ts";
import { holdsOf, type SentHold, thingRow } from "./page-world.ts";

/** Who writes the world's rows. */
export const BY: Source = { kind: "plugin", plugin: "test" };

/** A hold the page sent, with its id on the link. */
export type SentHoldWithId = SentHold & { readonly id: number };

/** A hooks test's world. */
export type HooksWorld = {
	readonly page: OpenedPage;
	readonly pi: string;
	readonly team: string;
	readonly secret: string;
	/** Anna's person id. */
	readonly anna: string;
	/** Runs `write` with the things store, as the server. */
	store<T>(write: (store: Reference<typeof ThingsStore>, ctx: Context) => Promise<T>): Promise<T>;
	/** Makes a bell named `name` in `workspace` (Team by default); Anna is given the ticks `ticks` on it in Team. */
	bell(options?: { readonly workspace?: string; readonly ticks?: readonly string[] }): Promise<string>;
	/** Gives (or with `gives` false withholds) Anna tick `tick` on `thing` in Team. */
	tick(thing: string, tick: string, gives?: boolean): Promise<void>;
	/** Sets what `Locate` answers Anna for `thing` in `workspace`: a let-in row of kind `kind` (the bell by default). */
	locate(workspace: string, thing: string, kind?: string): Promise<void>;
	/** Opens the probe `probe` with its params. */
	probe(probe: string, params?: Readonly<Record<string, string>>): Promise<void>;
	/** Waits until `selector` matches. */
	shows(selector: string): Promise<void>;
	/** Whether `selector` matches nothing now (assert it only after a wait for what would have shown it). */
	gone(selector: string): Promise<boolean>;
	/** Evaluates `expression` in the page. */
	value<T>(expression: string): Promise<T>;
	/** Holds back every frame from the first one naming `text` on, until `release`. */
	gate(text: string): Promise<void>;
	/** Waits until a frame is held back. */
	gated(): Promise<void>;
	/** Sends the frames held back, in order, and holds back no more. */
	release(): Promise<void>;
	/** The holds the page sent (the ones let go), in order. */
	holds(): Promise<readonly SentHoldWithId[]>;
	/** The ids of the holds the page released, in order. */
	releases(): Promise<readonly number[]>;
	/** Waits (up to `timeoutMs`) until the page released hold `id`. */
	released(id: number, timeoutMs: number): Promise<void>;
	/** Closes the page's links as a revoke would (`ServerRuntime.closeLinks` of its sign-in): the page reconnects. */
	dropLinks(): Promise<void>;
	close(): Promise<void>;
};

/**
 * Asserts the page logged no error and the server reported none, then closes the world, also when an assertion fails
 * (a case's `afterEach`).
 */
export async function closeChecked(w: HooksWorld): Promise<void> {
	try {
		assert.deepEqual(w.page.browser.errors, []);
		assert.deepEqual(w.page.server.errors, []);
	} finally {
		await w.close();
	}
}

/**
 * Takes the page's logged errors that are the language's reports (`chord page: { kind: messages, report }`: a text
 * found further down its language's chain is reported), asserting there are `count` of them and nothing else.
 */
export function takeMessageReports(w: HooksWorld, count: number): void {
	const logged = w.page.browser.errors.splice(0);
	assert.equal(logged.length, count, logged.join("\n"));
	for (const line of logged) assert.match(line, /^chord page: Object \{ kind: messages, report: Object \}$/);
}

/** A world whose page is signed in as Anna, with the plugins `plugins` and the built-ins `leaveOut` left out besides. */
export async function hooksWorld(
	options: {
		readonly plugins?: readonly string[];
		readonly leaveOut?: readonly string[];
		readonly viewport?: Viewport;
		readonly colorScheme?: "light" | "dark";
	} = {},
): Promise<HooksWorld> {
	let pi = "";
	let team = "";
	let secret = "";
	const page = await openPage(
		{
			plugins: ["test/plugins/hooks-probe", "test/plugins/things-fixtures", ...(options.plugins ?? [])],
			leaveOut: ["chrome", ...(options.leaveOut ?? [])],
			viewport: options.viewport ?? DESKTOP,
			colorScheme: options.colorScheme,
			as: (server, ctx) =>
				server.host.root(async (rctx) => {
					const store = await rctx.get(ThingsStore, {});
					pi = (await store.workspaces.children.page({ parent: "" }, 1, ctx)).items[0]!.workspace;
					const make = (name: string) =>
						store.makeWorkspace({ kind: "things.plain", workspace: pi, name, input: {}, by: BY }, ctx);
					team = await make("Team");
					secret = await make("Secret");
					const id = await store.createPerson({ name: "Anna", madeBy: BY }, ctx);
					await store.putParty({ workspace: team, party: { kind: "person", person: id }, source: BY }, ctx);
					return { kind: "person", id, name: "Anna" } as const;
				}, ctx),
		},
		context,
	);
	await page.browser.call("Page.addScriptToEvaluateOnNewDocument", { source: FRAMES });
	const anna = page.as.id;
	const store: HooksWorld["store"] = (write) =>
		page.server.host.root(async (ctx) => write(await ctx.get(ThingsStore, {}), ctx), context);
	const tick: HooksWorld["tick"] = async (thing, name, gives = true) => {
		await store((s, ctx) =>
			s.setTicks(
				{
					source: BY,
					ticks: [{ workspace: team, thing, party: { kind: "person", person: anna }, tick: name, gives }],
				},
				ctx,
			),
		);
	};
	const value = <T>(expression: string) => page.browser.evaluate<T>(expression);
	const frames = async () => (await value<number[][]>("window.sentFrames")).map((frame) => new Uint8Array(frame));
	return {
		page,
		pi,
		team,
		secret,
		anna,
		store,
		tick,
		bell: async ({ workspace = team, ticks = [] } = {}) => {
			const thing = await store((s, ctx) =>
				s.make({ kind: BellKind.name, name: "Bell", workspace, input: {}, by: BY }, ctx),
			);
			for (const name of ticks) await tick(thing, name);
			return thing;
		},
		locate: (workspace, thing, kind = BellKind.name) => {
			const params = { workspace, thing, person: "", group: "", under: "" };
			const answer: LocateAnswer = {
				kind: "ready",
				placement: "here",
				path: [],
				row: thingRow(thing, "Bell", { kind }),
			};
			return page.server.host.root(async (ctx) => {
				await (await ctx.get(Fixtures, {})).locate(
					{ list: "things.locate", params, caller: `person:${anna}`, answer },
					ctx,
				);
			}, context);
		},
		probe: (probe, params = {}) => page.open(`/w/${team}?${new URLSearchParams({ probe, ...params }).toString()}`),
		shows: (selector) => page.browser.wait(`document.querySelector(${JSON.stringify(selector)}) !== null`),
		gone: (selector) => value(`document.querySelector(${JSON.stringify(selector)}) === null`),
		value,
		gate: (text) => value(`void (window.gate.match = ${JSON.stringify(text)})`),
		gated: () => page.browser.wait("window.gate.held.length > 0"),
		release: () => value("window.releaseGate()"),
		holds: async () => {
			const sent = await frames();
			return sent.flatMap((bytes) => {
				if (bytes[0] !== HOLD) return [];
				const [hold] = holdsOf([DECODER.decode(bytes)]);
				return hold === undefined ? [] : [{ ...hold, id: varint(bytes) }];
			});
		},
		releases: async () => (await frames()).filter((bytes) => bytes[0] === RELEASE).map(varint),
		released: (id, timeoutMs) =>
			page.browser.wait(`window.sentFrames.some((f) => f[0] === ${RELEASE} && (${VARINT})(f) === ${id})`, timeoutMs),
		dropLinks: async () => {
			const signIn = await page.server.host.root(
				async (ctx) =>
					(await (await ctx.get(SignIns, {})).rows.ofPerson.page({ person: anna }, 10, ctx)).items[0]!.id,
				context,
			);
			(await page.server.host.registry(ServerRuntime, context)).value.closeLinks(signIn);
		},
		close: () => page.close(context),
	};
}

const DECODER = new TextDecoder();

/** Chord's binary link frames: a hold's kind byte and a release's (their hold's id a varint right after). */
const HOLD = 1;
const RELEASE = 2;

/** The varint after a frame's kind byte (unsigned LEB128): its hold's id; as page code too (`VARINT`). */
const VARINT = `(bytes) => {
	let value = 0;
	let scale = 1;
	for (const byte of bytes.slice(1)) {
		value += (byte & 0x7f) * scale;
		if (byte < 0x80) break;
		scale *= 0x80;
	}
	return value;
}`;

/** `VARINT` here. */
const varint = new Function(`return ${VARINT}`)() as (bytes: Uint8Array) => number;

/**
 * What the page runs before its own scripts: every frame its links send, kept as bytes in `window.sentFrames`; and
 * the gate: from the first frame naming `window.gate.match` on, frames are held back in order until `releaseGate()`.
 */
const FRAMES = `window.sentFrames = []; window.gate = { match: undefined, held: [] };
const send = WebSocket.prototype.send;
const bytesOf = (data) => typeof data === "string" ? new TextEncoder().encode(data)
	: ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : new Uint8Array(data);
WebSocket.prototype.send = function (data) {
	const bytes = bytesOf(data);
	const gate = window.gate;
	if (gate.held.length > 0 || (gate.match !== undefined && new TextDecoder().decode(bytes).includes(gate.match))) {
		gate.held.push([this, data, Array.from(bytes)]);
		return;
	}
	window.sentFrames.push(Array.from(bytes));
	return send.call(this, data);
};
window.releaseGate = () => {
	const held = window.gate.held.splice(0);
	window.gate.match = undefined;
	for (const [socket, data, bytes] of held) {
		window.sentFrames.push(bytes);
		send.call(socket, data);
	}
};`;
