// Tests of how Chord keeps errors (design §5, "A kept error keeps no code"): `handedOut` makes an error's stack and its
// causes' text in place; `keptError` makes an inert copy that keeps none of the code that raised it. The stores that
// use them are tested where they keep errors (attempt, object, reference, sources, reports).

import { describe, expect, it } from "vitest";
import { ChordError, isChordError, PluginError } from "../../src/data/index.ts";
import { handedOut, keptError, stackless } from "../../src/data/internal.ts";
import { expectCollected } from "../support.ts";

/**
 * An error made in a frame of a closure over `code` (what a plugin generation's frames keep), and a weak reference to
 * `code`: until the error's stack is text, V8 keeps that frame's function, and with it `code`.
 */
function madeBy(message: string, options?: ErrorOptions): { readonly error: Error; readonly code: WeakRef<object> } {
	const code = { message };
	const make = (): Error => new Error(code.message, options);
	return { error: make(), code: new WeakRef(code) };
}

/** A chain `depth` errors deep whose root's cause is an `AggregateError` of the root and the top: a loop, deep. */
function deepLoop(depth: number): Error {
	const root = new Error("root");
	let top = root;
	for (let i = 0; i < depth; i++) top = new Error("wrapped", { cause: top });
	root.cause = new AggregateError([root, top], "both");
	return top;
}

describe("handedOut: an error handed on, its stacks made text", () => {
	it("makes the stacks of the error and of its causes text, so their frames' code is collected while it is kept", async () => {
		const root = madeBy("root");
		const middle = madeBy("middle", { cause: root.error });
		const top = madeBy("top", { cause: middle.error });
		const kept = handedOut(top.error);
		expect(kept).toBe(top.error);
		await expectCollected(top.code, middle.code, root.code);
		expect([kept.stack, root.error.stack]).toEqual([
			expect.stringContaining("Error: top"),
			expect.stringContaining("Error: root"),
		]);
	});

	it("follows an aggregate's errors and its cause", async () => {
		const first = madeBy("first");
		const second = madeBy("second");
		const cause = madeBy("cause");
		const aggregate = new AggregateError([first.error, 1, second.error], "both", { cause: cause.error });
		handedOut(aggregate);
		await expectCollected(first.code, second.code, cause.code);
	});

	it("walks a loop through an aggregate 10,000 errors deep without recursion, and gives anything else back", () => {
		const top = deepLoop(10_000);
		expect(handedOut(top)).toBe(top);
		const value = { kind: "not an error" };
		expect(handedOut(value)).toBe(value);
	});
});

describe("keptError: an inert copy for a store", () => {
	it("keeps nothing of a plugin's error class: its getters, methods and the code they close over are collected", async () => {
		const { copy, code } = (() => {
			const code = { generation: 0 };
			class PluginOwnError extends Error {
				readonly data = { generation: 0, nested: [1, "two"] };
				readonly callback = (): number => code.generation;
				get detail(): number {
					return code.generation;
				}
			}
			const below = new PluginOwnError("below", { cause: () => code.generation });
			const error = new PluginOwnError("no source", { cause: below });
			error.name = "PluginOwnError";
			return { copy: keptError(error), code: new WeakRef(code) };
		})();
		await expectCollected(code);
		expect(copy).toBeInstanceOf(Error);
		expect(copy.constructor).toBe(Error);
		expect([copy.name, copy.message, copy.stack]).toEqual([
			"PluginOwnError",
			"no source",
			expect.stringContaining("PluginOwnError: no source"),
		]);
		// Its data fields as JSON data, a function left out; its cause copied alike, a function cause left out.
		const fields = copy as unknown as Record<string, unknown>;
		expect([fields.data, fields.callback, fields.detail]).toEqual([
			{ generation: 0, nested: [1, "two"] },
			undefined,
			undefined,
		]);
		const below = copy.cause as Error;
		expect([below.constructor, below.message, below.cause]).toEqual([Error, "below", undefined]);
		// A copy is kept as it is.
		expect(keptError(copy)).toBe(copy);
	});

	it("keeps a ChordError's and a PluginError's class and fields, and a built-in error class", () => {
		const details = { at: "args/n" };
		const chord = new ChordError({ code: "invalid", reason: "args", message: "args/n: bad", details }, { cause: 1 });
		const copied = keptError(chord);
		expect(copied).not.toBe(chord);
		expect(isChordError(copied, "invalid")).toBe(true);
		expect([copied.reason, copied.details, copied.cause, copied.stack]).toEqual(["args", details, 1, chord.stack]);
		const plugin = keptError(new PluginError("full", "the disk is full", { free: 0 }));
		expect([plugin instanceof PluginError, plugin.code, plugin.details]).toEqual([true, "full", { free: 0 }]);
		class Mine extends TypeError {}
		const typed = keptError(new Mine("not a number"));
		expect([typed.constructor, typed.message]).toEqual([TypeError, "not a number"]);
		const aggregate = keptError(new AggregateError([new Mine("a")], "both")) as AggregateError;
		expect([aggregate.constructor, aggregate.errors.map((each: Error) => each.constructor)]).toEqual([
			AggregateError,
			[TypeError],
		]);
	});

	it("copies a shared or looping cause once, and a loop 10,000 errors deep without recursion", () => {
		const a = new Error("a");
		const b = new Error("b", { cause: a });
		a.cause = b;
		const copy = keptError(a) as Error;
		const copiedB = copy.cause as Error;
		expect([copiedB.message, copiedB.cause]).toEqual(["b", copy]);
		const top = keptError(deepLoop(10_000)) as Error;
		expect(top.message).toBe("wrapped");
	});

	it("reads own data fields only: an accessor, even one that throws, is never run", () => {
		let runs = 0;
		const error = Object.defineProperty(new Error("setup failed"), "diagnostic", {
			enumerable: true,
			get() {
				runs++;
				throw new Error("resource closed");
			},
		});
		const copy = keptError(error) as Error & { readonly diagnostic?: unknown };
		expect([copy.message, copy.diagnostic, runs]).toEqual(["setup failed", undefined, 0]);
		// An error it cannot read at all (a message getter that throws) becomes one that says so: copying never throws.
		class Unreadable extends Error {
			override get message(): string {
				throw new Error("closed");
			}
		}
		expect((keptError(new Unreadable()) as Error).message).toBe("an error that could not be read");
	});

	it("reads a cause only through its walk: a chain of 100 errors with an enumerable cause is read 100 times, not 5,050", () => {
		let reads = 0;
		const make = (): Error =>
			Object.assign(new Error("wrapped"), {
				metadata: {
					toJSON: () => {
						reads++;
						return 1;
					},
				},
			});
		let top = make();
		for (let i = 1; i < 100; i++) {
			const error = make();
			error.cause = top;
			top = error;
		}
		const copy = keptError(top) as Error;
		expect([(copy.cause as Error).message, reads]).toEqual(["wrapped", 100]);
	});

	it("reads an aggregate's entries as data, never running an entry's getter, in both walks", () => {
		let runs = 0;
		const aggregate = new AggregateError([new Error("child"), new Error("second")], "no result");
		Object.defineProperty(aggregate.errors, 0, {
			get() {
				runs++;
				throw new Error("resource closed");
			},
		});
		expect(handedOut(aggregate)).toBe(aggregate);
		const copy = keptError(aggregate) as AggregateError;
		expect([runs, copy.errors.length, (copy.errors[1] as Error).message]).toEqual([0, 2, "second"]);
	});

	it("keeps an `errors` field of an error that is no aggregate as data (a validator's list of failures)", () => {
		const failures = [{ instancePath: "/n", keyword: "type", message: "must be integer" }];
		const copy = keptError(Object.assign(new Error("validation failed"), { errors: failures })) as Error & {
			readonly errors?: unknown;
		};
		expect(copy.errors).toEqual(failures);
	});

	it('keeps an error Chord made without a stack or a cause as it is; a missing stack is no text "undefined"', () => {
		const ended = stackless({ code: "released", reason: "ended", message: "app.x: ended" });
		expect(keptError(ended)).toBe(ended);
		const caused = stackless({ code: "unavailable", message: "waiting" }, { cause: new Error("below") });
		expect(keptError(caused)).not.toBe(caused);
		const bare = new Error("no stack");
		Object.defineProperty(bare, "stack", { value: undefined });
		expect((keptError(bare) as Error).stack).toBe("Error: no stack");
	});

	it("keeps a value that is no error as data: a primitive as it is, an object as its JSON", () => {
		const data = { n: 1, f: () => 1 };
		const copy = keptError(data);
		expect([keptError("down"), keptError(undefined), copy]).toEqual(["down", undefined, { n: 1 }]);
		expect(copy).not.toBe(data);
	});

	it("keeps a thrown object with no prototype without one, its data fields copied", () => {
		const thrown = Object.assign(Object.create(null) as Record<string, unknown>, { code: 7, f: () => 1 });
		const copy = keptError(thrown) as Record<string, unknown>;
		expect(copy).not.toBe(thrown);
		expect(Object.getPrototypeOf(copy)).toBe(null);
		expect({ ...copy }).toEqual({ code: 7 });
		expect(() => String(copy)).toThrow(TypeError);
	});
});
