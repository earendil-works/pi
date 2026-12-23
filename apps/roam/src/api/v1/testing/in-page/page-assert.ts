// `node:assert` in the page: the running Node's own (`node-assert.ts` bundles its source with `assertOf`), so an assertion
// says in the page what it says in a test of Node's. Here is what that source asks of Node: which kind a value is, a
// comparison of bytes, its errors' codes. `test/page-assert.test.ts` holds it to Node's assert in both places.
//
// An element, an event or another object of the browser's own keeps nothing where a comparison looks, so two of them
// would always be equal: they are refused ("not supported in the page"), the same one aside.

import type assert from "node:assert";
import { described } from "./described.ts";

/** One of Node's modules as it ships: a function of what Node gives each. */
export type NodeModule = (
	exports: object,
	require: (id: string) => unknown,
	module: { exports: unknown },
	process: object,
	internalBinding: (name: string) => object,
	primordials: object,
) => void;

/** What failed: the test process, where it prints, makes Node's own difference of its operands. */
class AssertionError extends Error {
	readonly code = "ERR_ASSERTION";
	readonly generatedMessage: boolean;
	readonly actual: unknown;
	readonly expected: unknown;
	readonly operator: string;
	constructor(options: { message?: unknown; actual: unknown; expected: unknown; operator: string }) {
		const { message, actual, expected, operator } = options;
		super(message === undefined ? (SAYS[operator] ?? operator) : String(message));
		this.name = "AssertionError";
		this.generatedMessage = message === undefined;
		this.actual = actual;
		this.expected = expected;
		this.operator = operator;
	}
}

const SAYS: Readonly<Record<string, string>> = {
	strictEqual: "Expected values to be strictly equal",
	deepStrictEqual: "Expected values to be strictly deep-equal",
	notStrictEqual: "Expected a value strictly unequal",
	notDeepStrictEqual: "Expected a value not strictly deep-equal",
};

/** Whether `read` answers for `value`: a built-in's own method or getter, which throws on anything else. */
const answers =
	(read: (this: never) => unknown) =>
	(value: unknown): boolean => {
		try {
			read.call(value as never);
			return true;
		} catch {
			return false;
		}
	};
const getter = (of: object, name: string) =>
	answers(Object.getOwnPropertyDescriptor(of, name)!.get as (this: never) => unknown);
const boxed = (read: (this: never) => unknown) => {
	const is = answers(read);
	return (value: unknown) => typeof value === "object" && value !== null && is(value);
};
const KEY = {};
const BOXED = {
	isNumberObject: boxed(Number.prototype.valueOf),
	isStringObject: boxed(String.prototype.valueOf),
	isBooleanObject: boxed(Boolean.prototype.valueOf),
	isBigIntObject: boxed(BigInt.prototype.valueOf),
	isSymbolObject: boxed(Symbol.prototype.valueOf),
};
const isArrayBuffer = getter(ArrayBuffer.prototype, "byteLength");
// Without its headers a page has no shared buffers, so no value is one.
const isSharedArrayBuffer =
	typeof SharedArrayBuffer === "undefined" ? () => false : getter(SharedArrayBuffer.prototype, "byteLength");
const isRegExp = getter(RegExp.prototype, "global");

/** Node's native modules, as far as its assert calls them. */
const BINDINGS: Readonly<Record<string, object>> = {
	types: {
		...BOXED,
		isBoxedPrimitive: (value: unknown) => Object.values(BOXED).some((is) => is(value)),
		isMap: getter(Map.prototype, "size"),
		isSet: getter(Set.prototype, "size"),
		isWeakMap: answers(function (this: WeakMap<object, unknown>) {
			WeakMap.prototype.has.call(this, KEY);
		}),
		isWeakSet: answers(function (this: WeakSet<object>) {
			WeakSet.prototype.has.call(this, KEY);
		}),
		isDate: answers(Date.prototype.getTime),
		isRegExp: (value: unknown) => value !== RegExp.prototype && isRegExp(value),
		isNativeError: (value: unknown) => ErrorOf.isError(value),
		isPromise: (value: unknown) => value instanceof Promise,
		isArrayBuffer,
		isSharedArrayBuffer,
		isAnyArrayBuffer: (value: unknown) => isArrayBuffer(value) || isSharedArrayBuffer(value),
	},
	util: {
		constants: { ONLY_ENUMERABLE: 2, SKIP_SYMBOLS: 16 },
		getOwnNonIndexProperties: (value: object, filter: number) =>
			Reflect.ownKeys(value).filter(
				(key) =>
					!isIndex(key) &&
					((filter & 16) === 0 || typeof key === "string") &&
					((filter & 2) === 0 || Object.prototype.propertyIsEnumerable.call(value, key)),
			),
	},
	buffer: {
		compare: (one: ArrayBufferView, other: ArrayBufferView) => {
			const [a, b] = [bytesOf(one), bytesOf(other)];
			const at = a.findIndex((byte, index) => byte !== b[index]);
			return at === -1 || at >= b.length ? Math.sign(a.length - b.length) : Math.sign(a[at]! - b[at]!);
		},
	},
};
const ErrorOf = Error as unknown as { isError(value: unknown): boolean };
const bytesOf = (view: ArrayBufferView) => new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
const isIndex = (key: string | symbol) =>
	typeof key === "string" && /^(0|[1-9]\d*)$/.test(key) && Number(key) < 2 ** 32 - 1;

/** Node's `process` as its assert asks it: no OpenSSL, so no value is a key of its crypto. */
const PROCESS = { versions: {} };

/** Node's error classes by their code, made as they are asked for. */
const codes = new Proxy({} as Record<string, new (...args: unknown[]) => TypeError>, {
	get: (_target, code) =>
		class extends TypeError {
			readonly code = String(code);
			constructor(...args: unknown[]) {
				super(`${String(code)}: ${args.map((arg) => (typeof arg === "string" ? arg : described(arg))).join(", ")}`);
			}
		},
});

/** Node's modules its assert requires that are not its source here. */
const SHIMS: Readonly<Record<string, unknown>> = {
	"internal/errors": { codes, isErrorStackTraceLimitWritable: () => false, hideStackFrames: (fn: unknown) => fn },
	"internal/assert/assertion_error": AssertionError,
	"internal/util/inspect": {
		inspect: (value: unknown) => described(value),
		format: (...args: unknown[]) => args.map((arg) => (typeof arg === "string" ? arg : described(arg))).join(" "),
	},
	"internal/errors/error_source": { getErrorSourceExpression: () => "The expression evaluated to a falsy value" },
	"internal/util": {
		isError: (value: unknown) => ErrorOf.isError(value) || value instanceof Error,
		setOwnProperty: (target: object, key: string, value: unknown) =>
			Object.defineProperty(target, key, { value, writable: true, enumerable: true, configurable: true }),
	},
	"internal/validators": {
		validateFunction: (value: unknown, name: string) => {
			if (typeof value !== "function") throw new codes.ERR_INVALID_ARG_TYPE!(name, "Function", value);
		},
		validateOneOf: () => {},
	},
	"internal/url": { isURL: (value: unknown) => value instanceof URL },
	buffer: { Buffer: class Buffer {} },
};

/** The browser's own object `value` is, by its class's name; none for JavaScript's, a view of bytes, a URL. */
function browserKind(value: object): string | undefined {
	for (
		let proto = Object.getPrototypeOf(value) as object | null;
		proto !== null;
		proto = Object.getPrototypeOf(proto)
	) {
		const tag = Object.getOwnPropertyDescriptor(proto, Symbol.toStringTag)?.value as unknown;
		if (typeof tag !== "string" || JAVASCRIPTS.has(proto)) continue;
		const made = (globalThis as unknown as Record<string, unknown>)[tag];
		if (typeof made === "function" && made.prototype === proto && tag !== "URL") return tag;
	}
	return undefined;
}
const JAVASCRIPTS = new Set<object>(
	[Map, Set, WeakMap, WeakSet, Promise, ArrayBuffer, DataView, Symbol, BigInt].map((made) => made.prototype),
);

/** Node's assert out of `sources`, by module. */
export function assertOf(sources: Readonly<Record<string, NodeModule>>): typeof assert {
	const primordials = {};
	const loaded = new Map<string, { exports: unknown }>();
	const load = (id: string): unknown => {
		if (id in SHIMS) return SHIMS[id];
		const known = loaded.get(id);
		if (known !== undefined) return known.exports;
		const source = sources[id];
		if (source === undefined)
			throw new Error(`node:assert in the page: this Node's needs ${id} too (node-assert.ts)`);
		const module = { exports: {} };
		loaded.set(id, module);
		source(
			module.exports,
			load,
			module,
			PROCESS,
			bindingOf,
			id === "internal/util/comparisons" ? comparing : primordials,
		);
		return module.exports;
	};
	const bindingOf = (name: string) => BINDINGS[name] ?? {};
	// The comparison asks this of each two objects of one class it looks into.
	const comparing = Object.create(primordials, {
		ObjectPrototypeToString: {
			value: (value: object) => {
				const kind = browserKind(value);
				if (kind !== undefined)
					throw new TypeError(
						`deepEqual: a ${kind} is not supported in the page: compare what you mean of it (its text, its value)`,
					);
				return Object.prototype.toString.call(value);
			},
		},
	}) as object;
	sources["internal/per_context/primordials"]!({}, load, { exports: {} }, PROCESS, bindingOf, primordials);
	return load("assert") as typeof assert;
}
