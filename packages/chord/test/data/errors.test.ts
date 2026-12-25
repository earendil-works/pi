import { describe, expect, expectTypeOf, it } from "vitest";
import { ChordError, type ChordErrorReason, isChordError, PluginError } from "../../src/data/index.ts";
import {
	asChordError,
	CHORD_ERROR_REASONS,
	chordErrorFromJson,
	invalid,
	PROTOCOL_VERSION,
	stackless,
	thrownMessage,
} from "../../src/data/internal.ts";

describe("stackless", () => {
	it("makes a ChordError with its code, reason and message, and no frame in its stack", () => {
		const limit = Error.stackTraceLimit;
		const error = stackless({ code: "released", reason: "ended", message: "a thing: ended" });
		expect(isChordError(error, "released")).toBe(true);
		expect([error.code, error.reason, error.message]).toEqual(["released", "ended", "a thing: ended"]);
		expect(error.stack).toBe("ChordError: a thing: ended");
		// The limit is the caller's again: an error made right after has its frames.
		expect(Error.stackTraceLimit).toBe(limit);
		expect(new ChordError({ code: "gone", message: "m" }).stack).toContain("errors.test.ts");
	});
});

describe("ChordError", () => {
	it("is a tagged union: a wrong pairing is a type error", () => {
		new ChordError({ code: "invalid", reason: "args", message: "m" });
		new ChordError({ code: "unavailable", message: "m" });
		new ChordError({ code: "unavailable", reason: "locked", message: "m" });
		// @ts-expect-error: invalid requires a reason
		new ChordError({ code: "invalid", message: "m" });
		// @ts-expect-error: gone carries no reason
		new ChordError({ code: "gone", reason: "args", message: "m" });
		// @ts-expect-error: part belongs to too_large
		new ChordError({ code: "unavailable", reason: "part", message: "m" });
	});

	it("narrowing on code narrows reason", () => {
		const error = new ChordError({ code: "too_large", reason: "part", message: "m" }) as ChordError;
		if (error.code === "invalid") expectTypeOf(error.reason).toEqualTypeOf<ChordErrorReason<"invalid">>();
		if (error.code === "unavailable")
			expectTypeOf(error.reason).toEqualTypeOf<
				| "locked"
				| "park_timeout"
				| "busy"
				| "storage_failed"
				| "undeclared"
				| "version"
				| "reload_cycle"
				| undefined
			>();
		if (error.code === "gone") expectTypeOf(error.reason).toEqualTypeOf<undefined>();
		expect(error).toBeInstanceOf(Error);
		expect(error.name).toBe("ChordError");
	});

	it("round-trips through JSON without stack or cause", () => {
		const details = { path: "/text" };
		const error = new ChordError(
			{ code: "invalid", reason: "args", message: "args/text: bad", details },
			{ cause: new Error("x") },
		);
		const json = JSON.parse(JSON.stringify(error));
		expect(json).toEqual({ code: "invalid", reason: "args", message: "args/text: bad", details });
		const back = chordErrorFromJson(json);
		expect(back).toBeInstanceOf(ChordError);
		expect(back.toJSON()).toEqual(json);
		// No frames: they would be the decoder's, never where it was raised, and a wire failure is often kept.
		expect(back.stack).toBe("ChordError: args/text: bad");
		expect(new ChordError({ code: "gone", message: "m" }).toJSON()).toEqual({ code: "gone", message: "m" });
	});

	it("keeps details by reference", () => {
		const details = { large: [1, 2, 3] };
		expect(chordErrorFromJson({ code: "gone", message: "m", details }).details).toBe(details);
	});

	it.each([
		["not an object", "x", "not an object"],
		["null", null, "not an object"],
		["an array", [], "not an object"],
		["unknown key", { code: "gone", message: "m", stack: "s" }, 'unknown key "stack"'],
		["unknown code", { code: "teapot", message: "m" }, "unknown code"],
		["inherited name as code", { code: "toString", message: "m" }, "unknown code"],
		["code not a string", { code: 1, message: "m" }, "unknown code"],
		["invalid without reason", { code: "invalid", message: "m" }, "reason not allowed for invalid"],
		["reason not allowed", { code: "gone", reason: "args", message: "m" }, "reason not allowed for gone"],
		[
			"reason of another code",
			{ code: "unavailable", reason: "part", message: "m" },
			"reason not allowed for unavailable",
		],
		["message not a string", { code: "gone", message: 1 }, "message is not a string"],
	])("chordErrorFromJson refuses %s", (_case, raw, problem) => {
		expect(() => chordErrorFromJson(raw)).toThrow(`Invalid ChordError JSON: ${problem}`);
	});
});

describe("protocol table", () => {
	it("is pinned together with PROTOCOL_VERSION", () => {
		// PROTOCOL_VERSION 6 since the `principal` message, 5 since ERNDL-1477 (`hold.rebind`), 4 since `bound.granted` indexed a version's ticks (design
		// §22), 3 since ERNDL-1242 (the `follow` message, `hold.follows`, `state` entries' `fresh`): every change of the
		// table bumps it.
		const pinned = {
			version: 6,
			reasons: {
				invalid: ["args", "params", "member", "host_address", "reentrant", "read_after_bulk", "cycle"],
				contract_mismatch: ["updating"],
				forbidden: ["revoked"],
				gone: [],
				not_ready: [],
				released: ["ended", "closed", "settled", "version", "discarded"],
				too_large: ["part"],
				unavailable: ["locked", "park_timeout", "busy", "storage_failed", "undeclared", "version", "reload_cycle"],
				aborted: [],
			},
		};
		const changed =
			PROTOCOL_VERSION !== pinned.version || JSON.stringify(CHORD_ERROR_REASONS) !== JSON.stringify(pinned.reasons);
		expect(changed, "the error table changed: bump PROTOCOL_VERSION and update this pin").toBe(false);
	});
});

describe("helpers", () => {
	it("isChordError checks the class and optionally the code", () => {
		const error = invalid("member", "no method");
		expect(isChordError(error)).toBe(true);
		expect(isChordError(error, "invalid")).toBe(true);
		expect(isChordError(error, "gone")).toBe(false);
		expect(isChordError(new Error("x"))).toBe(false);
		expect(isChordError({ code: "invalid", reason: "member", message: "m" })).toBe(false);
	});

	it("invalid builds an invalid error with its reason and details", () => {
		const error = invalid("params", "params/a: missing", { path: "/a" });
		expect(error.toJSON()).toEqual({
			code: "invalid",
			reason: "params",
			message: "params/a: missing",
			details: { path: "/a" },
		});
		expectTypeOf(error.code).toEqualTypeOf<"invalid">();
	});

	it("asChordError keeps a ChordError and wraps anything else as unavailable", () => {
		const chord = invalid("cycle", "c");
		expect(asChordError(chord, "open")).toBe(chord);
		const foreign = new TypeError("boom");
		const wrapped = asChordError(foreign, "open notes");
		expect(wrapped.toJSON()).toEqual({ code: "unavailable", message: "open notes: boom" });
		expect(wrapped.cause).toBe(foreign);
		expect(asChordError("text", "open").message).toBe("open: text");
	});

	it("thrownMessage reads any thrown value and never throws", () => {
		expect(thrownMessage(new TypeError("boom"))).toBe("boom");
		expect(thrownMessage("text")).toBe("text");
		expect(thrownMessage(7)).toBe("7");
		expect(thrownMessage(Object.create(null))).toBe("[an unprintable object]");
		const getter = new Error("hidden");
		Object.defineProperty(getter, "message", {
			get: () => {
				throw new Error("no message");
			},
		});
		expect(thrownMessage(getter)).toBe("[an unprintable object]");
		// An ordinary object: `String` reaches `Object.prototype.toString`, which reads the tag.
		const tag = Object.create(Object.prototype, {
			[Symbol.toStringTag]: {
				get: () => {
					throw new Error("no tag");
				},
			},
		});
		expect(thrownMessage(tag)).toBe("[an unprintable object]");
	});
});

describe("PluginError", () => {
	it("carries a plugin's code, message and JSON details", () => {
		const error = new PluginError("quota", "too many", { limit: 3 });
		expect(error).toBeInstanceOf(Error);
		expect(error).toMatchObject({ name: "PluginError", code: "quota", message: "too many", details: { limit: 3 } });
		expect(new PluginError("c", "m").details).toBeUndefined();
	});
});
