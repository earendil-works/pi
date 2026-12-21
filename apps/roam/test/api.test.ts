// Pi Roam's API module (`src/api/v1/index.ts`): `contribute`, an object that only contributes, with what a facet's own
// `self.contribute` cannot use; `until`, the first value of a watchable that passes; and `reportError`, which describes
// any value it is given in one line and never throws. The API's module graphs: `/v1` holds no Node module (it bundles
// for a browser, as a page does), and a session worker's never reaches `/v1/server` (the server's HTTP stack stays out
// of every worker).

import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import { fileURLToPath } from "node:url";
import { createHost } from "@earendil-works/chord";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import {
	ChordError,
	constant,
	contribute,
	defineFacet,
	type PiRoamPrincipal,
	PluginError,
	plugin,
	reportError,
	str,
	until,
	type Writable,
	withAbortSignal,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import { build, type Metafile } from "esbuild";

const testNames = plugin("test");

/** A registry of greetings, composed into one list. */
const Greetings = testNames.registry<string, readonly string[]>("greetings", { version: 1 });

const Names = testNames.local("names", { version: 1, params: {}, members: { name: str() } });

const facet = defineFacet((host) => {
	host.serve(Greetings, { compose: (table) => table.map(({ value }) => value) });
	host.serve(Names, () => ({ name: constant("Pi") }));
	// The contribution follows another object's state: it needs a reference, so it needs an object.
	contribute(host, "test.greeter", (self) => {
		const names = self.get(Names, {});
		self.contribute(
			Greetings,
			self.derive([names.name], ([name]) => `hello ${name}`),
		);
	});
});

describe("contribute", () => {
	it("contributes from a host-lifetime object with no members", async () => {
		const host = createHost<PiRoamPrincipal>({ onError: () => {} });
		await host.load([{ name: "@test/contribute", facet }], context);
		const greetings = await host.registry(Greetings, context);
		assert.deepEqual(greetings.value, ["hello Pi"]);
		await host.close(context);
	});
});

/** A registry summing its contributions: one writable count, set by the test. */
const Counts = testNames.registry<number, number>("counts", { version: 1 });

/** A host serving `Counts` with one contributed count, and that count. */
async function counted() {
	let count: Writable<number> | undefined;
	const host = createHost<PiRoamPrincipal>({ onError: () => {} });
	const counting = defineFacet((host) => {
		host.serve(Counts, { compose: (table) => table.reduce((sum, { value }) => sum + value, 0) });
		contribute(host, "test.count", (self) => {
			count = self.writable(0);
			self.contribute(Counts, count);
		});
	});
	await host.load([{ name: "@test/until", facet: counting }], context);
	return { host, count: count!, counts: await host.registry(Counts, context) };
}

describe("until", () => {
	/** A deadline for a wait that should end: a failing case fails, never hangs. */
	const soon = () => withAbortSignal(AbortSignal.timeout(5000), context);

	it("resolves with the current value when it passes, else with the first later one that does", async () => {
		const { host, count, counts } = await counted();
		try {
			assert.equal(await until(counts, (n) => n === 0, soon()), 0);
			const later = until(counts, (n) => n >= 2, soon());
			count.set(1);
			count.set(2);
			assert.equal(await later, 2);
		} finally {
			await host.close(context);
		}
	});

	it("rejects with the context's reason when it aborts, and when the watch ends first", async () => {
		const { host, counts } = await counted();
		try {
			const { context: cancellable, cancel } = withCancel(soon());
			const aborted = until(counts, (n) => n > 0, cancellable);
			cancel(new Error("gave up"));
			await assert.rejects(aborted, /gave up/);
			const ended = until(counts, (n) => n > 0, soon());
			await host.close(context);
			await assert.rejects(ended, /until: the watch/);
		} finally {
			await host.close(context);
		}
	});

	// Astra S6, review round 4: a caller that had gone away got the value of a watch made after its abort.
	it("gives no value to a caller that aborted, before the call or while the watch is made, though the value passes", async () => {
		const before = withCancel(context);
		before.cancel(new Error("cancelled before"));
		await assert.rejects(
			until(constant(1), (n) => n === 1, before.context),
			/cancelled before/,
		);
		const { host, counts } = await counted();
		try {
			const during = withCancel(context);
			const waiting = until(counts, (n) => n === 0, during.context);
			during.cancel(new Error("cancelled during"));
			await assert.rejects(waiting, /cancelled during/);
		} finally {
			await host.close(context);
		}
	});
});

describe("reportError", () => {
	/** What `reportError` printed for `error`: one line on stderr. */
	const printed = (error: unknown): string => {
		const lines: string[] = [];
		const spy = mock.method(console, "error", (line: string) => void lines.push(line));
		try {
			reportError("Pi Roam test", error, context);
		} finally {
			spy.mock.restore();
		}
		assert.equal(lines.length, 1);
		return lines[0]!;
	};

	it("prints a Chord error by its code, message and cause, and any other error with its stack", () => {
		const chord = new ChordError(
			{ code: "unavailable", reason: "storage_failed", message: "store: storage failed" },
			{ cause: new Error("disk full") },
		);
		assert.match(printed(chord), /Pi Roam test: unavailable: store: storage failed \(cause: disk full\)$/);
		assert.match(printed(new TypeError("bad")), /Pi Roam test: TypeError: bad\n\s+at /);
		assert.match(printed("plain"), /Pi Roam test: plain$/);
	});

	// A plugin's error fell through to its stack: its code and details were lost (piece B round 1).
	it("prints a plugin's error by its code, message and details, also inside a report", () => {
		const error = new PluginError("interface_version", "incompatible", { wanted: 2, has: 1 });
		assert.match(printed(error), /Pi Roam test: interface_version: incompatible \{"wanted":2,"has":1\}$/);
		assert.match(printed(new PluginError("gone", "no such thing")), /Pi Roam test: gone: no such thing$/);
		assert.match(printed({ failed: [{ plugin: "p", error }] }), /"error":"interface_version: incompatible \{/);
	});

	it("prints a report object as JSON, its errors described", () => {
		const line = printed({
			kind: "worker",
			error: new ChordError({ code: "invalid", reason: "args", message: "no" }),
		});
		assert.match(line, /\{"kind":"worker","error":"invalid: no"\}$/);
	});

	// Sol, review round 2 (S4): a BigInt or a cyclic value threw past `reportError`, replacing the failure it reported.
	it("never throws: a BigInt, a cycle, a throwing getter, an object without a prototype", () => {
		const cyclic: { name: string; self?: unknown } = { name: "loop" };
		cyclic.self = cyclic;
		const throwing = {
			get boom(): never {
				throw new Error("getter");
			},
		};
		assert.match(printed({ records: 1n }), /\{"records":"1n"\}$/);
		assert.match(printed(1n), /Pi Roam test: 1$/);
		assert.match(printed(cyclic), /\{"name":"loop","self":"\[cycle\]"\}$/);
		assert.match(printed(throwing), /Pi Roam test: \[an unprintable object\]$/);
		assert.match(printed(Object.create(null)), /Pi Roam test: \{\}$/);
		const chord = new ChordError({ code: "invalid", reason: "args", message: "no" }, { cause: 2n });
		assert.match(printed(chord), /invalid: no \(cause: 2\)$/);
	});

	// Astra, review round 3 (S6): the fallback read `Symbol.toStringTag`, so a value whose tag getter throws too threw
	// out of `reportError`.
	it("never runs a failing value's code again in its fallback", () => {
		const hostile = {
			get boom(): never {
				throw new Error("getter");
			},
			get [Symbol.toStringTag](): never {
				throw new Error("tag");
			},
		};
		assert.match(printed(hostile), /Pi Roam test: \[an unprintable object\]$/);
	});

	// Opus, review round 3 (N6): a value referenced twice was shown as a cycle.
	it("shows a value referenced twice both times, and only a real cycle as one", () => {
		const shared = { n: 1 };
		const loop: { self?: unknown } = {};
		loop.self = loop;
		assert.match(
			printed({ a: shared, b: [shared], loop }),
			/\{"a":\{"n":1\},"b":\[\{"n":1\}\],"loop":\{"self":"\[cycle\]"\}\}$/,
		);
	});
});

/** The files a Node bundle of `entry` reads of Pi Roam's own modules (its self-imports by the condition `source`). */
async function piRoamInputsOf(entry: string): Promise<Metafile["inputs"]> {
	const result = await build({
		entryPoints: [fileURLToPath(new URL(entry, import.meta.url))],
		bundle: true,
		write: false,
		metafile: true,
		platform: "node",
		format: "esm",
		conditions: ["source"],
		logLevel: "silent",
		// Only Pi Roam's own modules are followed: every other package stays an import, read by its specifier.
		plugins: [
			{
				name: "pi-roam-only",
				setup: (on) =>
					on.onResolve({ filter: /^[^./]/ }, ({ path }) =>
						path.startsWith("@earendil-works/pi-roam/") ? undefined : { path, external: true },
					),
			},
		],
	});
	return result.metafile.inputs;
}

/** Every import `inputs` make of a module outside them, by specifier. */
function externalImports(inputs: Metafile["inputs"]): string[] {
	return Object.values(inputs).flatMap(({ imports }) =>
		imports.filter(({ external }) => external).map(({ path }) => path),
	);
}

describe("the API's module graphs", () => {
	// Astra M4 and Fable S1, ERNDL-1295 review round 2: a graph that left every other package out passed a bare "fs".
	it("`/v1` holds no Node module: it bundles for a browser, every package it reaches included", async () => {
		const result = await build({
			entryPoints: [fileURLToPath(new URL("../src/api/v1/index.ts", import.meta.url))],
			bundle: true,
			write: false,
			metafile: true,
			platform: "browser",
			format: "esm",
			conditions: ["source"],
			logLevel: "silent",
		});
		const inputs = Object.keys(result.metafile.inputs);
		assert.ok(
			inputs.some((file) => file.includes("packages/chord/src/")),
			"Chord's modules were bundled",
		);
	});

	it("a session worker's modules never reach `/v1/server`", async () => {
		const inputs = await piRoamInputsOf("../src/worker.ts");
		assert.ok(
			Object.keys(inputs).some((file) => file.endsWith("src/api/v1/worker.ts")),
			"the graph was followed",
		);
		assert.deepEqual(
			Object.keys(inputs).filter((file) => file.endsWith("src/api/v1/server.ts") || file.endsWith("src/server.ts")),
			[],
		);
		assert.deepEqual(
			externalImports(inputs).filter((path) => path.startsWith("@earendil-works/chord/http")),
			[],
		);
	});
});
