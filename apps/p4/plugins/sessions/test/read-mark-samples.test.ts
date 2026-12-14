// The docs' read-mark samples run as written (Opus and Astra, round 1): target §20's `useMarkRead` (what the coding
// app's frame passes as the transcript's `onShown`) and the recipe "a mark that only rises", each cut from its
// document, its types stripped, and run against a real server's `MyMarks` as a person whose read mark is already
// further: the refusal (`markBelow`) is taken as done, not as an error; a newer answer is stored; any other refusal (a
// session the person isn't present in) stays an error (the action's, or what the frame reports). The page's hooks are
// stand-ins with the same behaviour (`useAction` records a rejection as its error, `reportError` the failure it gets;
// the marks are held, so the effect writes nothing kept), the transcript plugin's `markRead` is its code's, and
// `messageOf` reads a refusal's message as `/v1/web`'s does (Node can't load the page's modules).

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { afterEach, beforeEach, describe, it } from "node:test";
import { runInNewContext } from "node:vm";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type EpochMs,
	isChordError,
	MyMarks,
	type P4Principal,
	type Reference,
	type SessionId,
} from "@earendil-works/p4/v1";
import { ids, Place } from "@earendil-works/p4/v1/testing";
import { BY } from "../../../test/things/kind-server.ts";
import { ReadAt } from "../contract.ts";
import { type SessionsServer, sessionsServer } from "./sessions.ts";

const DOCS = new URL("../../../docs/", import.meta.url);

/**
 * The lines of `doc` from the first starting with `from` (after the first line starting with `after`, when given)
 * through the first after it equal to `to`.
 */
function cut(doc: string, from: string, to: string, after?: string): string {
	const lines = readFileSync(new URL(doc, DOCS), "utf8").split("\n");
	const anchor = after === undefined ? 0 : lines.findIndex((line) => line.trimStart().startsWith(after));
	assert.ok(anchor >= 0, `${doc}: no line starting with ${after}`);
	const start = lines.findIndex((line, at) => at >= anchor && line.trimStart().startsWith(from));
	assert.ok(start >= 0, `${doc}: no line starting with ${from}`);
	const end = lines.findIndex((line, at) => at > start && line === to);
	assert.ok(end > start, `${doc}: no end ${JSON.stringify(to)} after ${from}`);
	return lines.slice(start, end + 1).join("\n");
}

/** What `messageOf` reads (`things/texts.ts`): a refusal's message as data. */
function messageOf(error: unknown): { readonly key: string } | undefined {
	return (error as { details?: { message?: { key: string } } } | undefined)?.details?.message;
}

/**
 * The transcript plugin's `markRead` (`transcript/mark-read.ts`), with this file's `messageOf`: it takes the held
 * snapshot and calls its `plain.set`.
 */
async function markRead(
	marks: { readonly plain: Reference<typeof MyMarks> },
	session: SessionId,
	answeredAt: EpochMs,
	ctx: Ctx<P4Principal>,
): Promise<void> {
	try {
		await marks.plain.set({ workspace: session, row: session, mark: ReadAt.name, value: answeredAt }, ctx);
	} catch (failure: unknown) {
		if (!(isChordError(failure, "invalid") && messageOf(failure)?.key === "markBelow")) throw failure;
	}
}

/**
 * A sample's surroundings: the page's hooks as stand-ins; the last error recorded (the action's, or the one reported)
 * and every write it started, to wait for.
 */
function surroundings(marks: Reference<typeof MyMarks>, ctx: Ctx<P4Principal>) {
	const state = { error: undefined as unknown, writes: [] as Promise<unknown>[] };
	const action = {
		run(fn: (ctx: Ctx<P4Principal>) => Promise<unknown>) {
			state.writes.push(
				fn(ctx).catch((error: unknown) => {
					state.error = error;
				}),
			);
		},
	};
	// The held snapshot both samples get (`MyMarks`' `set` is given by no tick): target §20's through `useHeld`, the
	// recipe's as its `marks`.
	const held = { data: {}, can: {}, plain: marks };
	const scope = {
		useHeld: () => ({ kind: "ready", held, connection: "current" }),
		useAction: () => action,
		useRef: <T>(current: T) => ({ current }),
		useCallback: <F>(fn: F) => fn,
		useEffect: (effect: () => void) => effect(),
		NO_READ: [],
		marks: held,
		action,
		MyMarks,
		ReadAt,
		BACKGROUND_CONTEXT: ctx,
		isChordError,
		messageOf,
		markRead: (...args: Parameters<typeof markRead>) => {
			const write = markRead(...args);
			state.writes.push(write.catch(() => {}));
			return write;
		},
		reportError: (_message: string, failure: unknown) => {
			state.error = failure;
		},
	};
	return { state, scope };
}

/** The samples, each as a function of the session and the value to mark read. */
const SAMPLES: readonly { readonly name: string; readonly code: () => string; readonly call: string }[] = [
	{
		name: "target §20's useMarkRead",
		code: () =>
			cut("target-api.md", "function useMarkRead(session: SessionId)", "  }")
				.split("\n")
				.map((line) => line.slice(2))
				.join("\n"),
		call: "(session, value) => useMarkRead(session)(value)",
	},
	{
		name: "the recipe's mark that only rises",
		code: () => {
			// The recipe's `useMarkSeen` runs this call in its effect, indented two levels inside it.
			const body = cut("recipes.md", "action.run(async (ctx) =>", "    });", "export const SeenAt")
				.split("\n")
				.map((line) => line.slice(4))
				.join("\n");
			return `const mark = (workspace, tally, shown, SeenAt) => {\n${body}\n}`;
		},
		call: "(session, value) => mark(session, session, value, ReadAt)",
	},
];

let s: SessionsServer;
let session: SessionId;
let leo: Extract<P4Principal, { kind: "person" }>;

beforeEach(async () => {
	s = await sessionsServer(context);
	const team = await s.n.things.makeWorkspace(
		{ kind: Place.name, workspace: s.n.pi, name: "Team", input: {}, by: BY },
		context,
	);
	leo = await s.n.person("Leo", team);
	session = await s.session("Release notes", {}, team);
	await s.n.things.setMark(
		{ person: leo.person, workspace: session, row: session, mark: ReadAt.name, value: ids.epochMs(1200) },
		context,
	);
});

afterEach(() => s.close());

/** Runs `sample` as Leo marking `target` read up to `value`; the action's error after it settled. */
function run(sample: (typeof SAMPLES)[number], target: string, value: number): Promise<unknown> {
	return s.n.host.root(
		async (ctx) => {
			const marks = await ctx.get(MyMarks, {}, { readyTimeout: 500 });
			const { state, scope } = surroundings(marks, ctx);
			const markRead = runInNewContext(`${stripTypeScriptTypes(sample.code())};\n(${sample.call})`, scope) as (
				session: string,
				value: number,
			) => void;
			markRead(target, value);
			await Promise.all(state.writes);
			// A rejection's handler (the sample's `catch`) runs a turn after the write settles.
			await new Promise((resolve) => setImmediate(resolve));
			return state.error;
		},
		context,
		{ principal: leo },
	);
}

/** Leo's read mark on the session, stored. */
async function stored(): Promise<unknown> {
	const marks = s.n.world.rows("marks").filter((row) => row.person === leo.person && row.mark === ReadAt.name);
	return marks.length === 0 ? undefined : JSON.parse(String(marks[0]!.value));
}

describe("the docs' read-mark samples", () => {
	for (const sample of SAMPLES) {
		it(`${sample.name}: read further elsewhere is done, newer stored, another refusal an error`, async () => {
			assert.equal(await run(sample, session, 900), undefined);
			assert.equal(await stored(), 1200);
			assert.equal(await run(sample, session, 1500), undefined);
			assert.equal(await stored(), 1500);
			const error = await run(sample, "no-such-session", 5);
			assert.ok(isChordError(error, "forbidden"), "a refusal other than markBelow stays the action's error");
		});
	}
});
