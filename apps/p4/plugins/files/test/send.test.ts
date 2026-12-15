// The upload seam (`send.ts`): `putFile` resolves the route's status for every end of its request but the caller's
// abort: a status that landed or refused, 0 for a network failure, a request the browser aborted, or one that couldn't
// be sent (reported); it rejects only with the signal's reason, also when aborted before anything was sent. A fake
// `XMLHttpRequest` plays each end. Run with `node --test` (no browser).

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { putFile } from "../send.ts";

/** How the fake request ends: an answer of that status, a network failure, a browser abort, a throwing send, or held. */
type End = number | "error" | "abort" | "throw" | "held";

let end: End = 200;
/** The fake request made last, to abort it from the caller's signal. */
let last: FakeRequest | undefined;

/** A fake `XMLHttpRequest`: its `send` ends as `end` says. */
class FakeRequest {
	readonly upload: { onprogress?: (event: { loaded: number }) => void } = {};
	status = 0;
	onload?: () => void;
	onerror?: () => void;
	onabort?: () => void;
	constructor() {
		last = this;
	}
	open(): void {}
	send(): void {
		if (end === "throw") throw new Error("the test's send refused");
		if (end === "held") return;
		queueMicrotask(() => {
			if (end === "error") this.onerror?.();
			else if (end === "abort") this.onabort?.();
			else if (typeof end === "number") {
				this.status = end;
				this.onload?.();
			}
		});
	}
	abort(): void {
		this.onabort?.();
	}
}

const FILE = new File(["bytes"], "crash.log");

/** A `putFile` with a live signal, as it settles: its status, or what it rejected with. */
const settled = () =>
	putFile("/up", FILE, () => {}, new AbortController().signal).catch((error: unknown) => ({ rejected: error }));

describe("putFile", () => {
	const real = globalThis.XMLHttpRequest;
	beforeEach(() => {
		Object.assign(globalThis, { XMLHttpRequest: FakeRequest });
	});
	afterEach(() => {
		Object.assign(globalThis, { XMLHttpRequest: real });
	});

	it("resolves the route's status: landed, refused, or 0 for a network failure", async () => {
		for (const [ends, status] of [
			[200, 200],
			[403, 403],
			["error", 0],
		] as const) {
			end = ends;
			assert.equal(await putFile("/up", FILE, () => {}, new AbortController().signal), status);
		}
	});

	// Astra, milestone 4: these rejected, and the composer's chip stayed uploading for good.
	it("resolves 0 for a request the browser aborted, and for one that couldn't be sent (reported)", async () => {
		end = "abort";
		assert.equal(await settled(), 0, "a PUT the browser aborted resolves 0");
		end = "throw";
		// `reportError` writes one console line.
		const reported = mock.method(console, "error", () => {});
		try {
			assert.equal(await settled(), 0, "a PUT that couldn't be sent resolves 0");
		} finally {
			reported.mock.restore();
		}
		assert.equal(reported.mock.callCount(), 1);
		assert.match(String(reported.mock.calls[0]?.arguments[0]), /files: an upload could not be sent/);
	});

	it("rejects with the signal's reason once the caller aborts, before or while sending", async () => {
		const before = new AbortController();
		before.abort(new Error("gone before"));
		await assert.rejects(
			putFile("/up", FILE, () => {}, before.signal),
			/gone before/,
		);
		end = "held";
		const during = new AbortController();
		const sending = putFile("/up", FILE, () => {}, during.signal);
		assert.ok(last !== undefined);
		during.abort(new Error("gone while sending"));
		await assert.rejects(sending, /gone while sending/);
	});
});
