// What a page sends (`pageWorld`'s `recordFrames` and `holds`; p4's own page tests use the rest through
// `test/page-tools.ts`): every frame the page's links send, recorded from its next document on, read as holds, releases,
// calls and follows; and a gate that holds frames back, from the first one naming a text, until the test lets them go,
// so a hold stays loading on the page for as long as a case needs, with no timing of its own.

import type { Browser } from "./browser.ts";

/** One hold the page sent: its contract and its params (as the frame carries them). */
export type SentHold = { readonly id: number; readonly contract: string; readonly params: string };

/** What the recorder needs of a page: its browser (an opened page's, or a second browser of the same server). */
export type Paged = { readonly browser: Browser };

/**
 * Records every frame `page`'s links send from its next document on (`sentFrames`, `sentHolds` read them), and
 * installs the gate (`gateFrames`): call before the probe.
 */
export async function recordFrames(page: Paged): Promise<void> {
	await page.browser.call("Page.addScriptToEvaluateOnNewDocument", { source: RECORD_FRAMES });
}

/**
 * One frame the page's links sent: a hold (its id, contract and params), a release (its hold's id), a call (its id), a
 * follow (its hold's id), or another kind.
 */
export type SentFrame =
	| { readonly kind: "hold"; readonly id: number; readonly contract: string; readonly params: string }
	| { readonly kind: "release"; readonly id: number }
	| { readonly kind: "call"; readonly id: number }
	| { readonly kind: "follow"; readonly id: number }
	| { readonly kind: "other" };

/** The frames `page` sent since `recordFrames` (those the gate let go), in order. */
export async function sentFrames(page: Paged): Promise<readonly SentFrame[]> {
	const frames = await page.browser.evaluate<number[][]>("window.sentFrames ?? []");
	return frames.map((frame) => frameOf(new Uint8Array(frame)));
}

/** The holds `page` sent since `recordFrames`, in order. */
export async function sentHolds(page: Paged): Promise<readonly SentHold[]> {
	return (await sentFrames(page)).flatMap((frame) => (frame.kind === "hold" ? [frame] : []));
}

/** Holds back every frame `page` sends from the first one naming `text` on, until `releaseFrames` (`""`: every one). */
export async function gateFrames(page: Paged, text: string): Promise<void> {
	await page.browser.evaluate(`void (window.gate.match = ${JSON.stringify(text)})`);
}

/** The frames the gate holds back now, in order. */
export async function heldFrames(page: Paged): Promise<readonly SentFrame[]> {
	const frames = await page.browser.evaluate<number[][]>("window.gate.held.map(([, , bytes]) => bytes)");
	return frames.map((frame) => frameOf(new Uint8Array(frame)));
}

/** Waits until the gate holds a frame back. */
export function gatedFrames(page: Paged): Promise<void> {
	return page.browser.wait("window.gate.held.length > 0");
}

/**
 * Sends the frames the gate held back, in order, and holds back no more; with `count`, only the first `count` of them,
 * the rest (and every frame after them) still held.
 */
export async function releaseFrames(page: Paged, count?: number): Promise<void> {
	await page.browser.evaluate(`window.releaseGate(${count ?? ""})`);
}

/**
 * What the page runs before its own scripts: every frame its links send, kept as bytes in `window.sentFrames`; and the
 * gate: from the first frame naming `window.gate.match` on, frames are held back in order until `releaseGate(count?)`.
 */
const RECORD_FRAMES = `window.sentFrames = []; window.gate = { match: undefined, held: [] };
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
window.releaseGate = (count) => {
	const held = window.gate.held.splice(0, count ?? window.gate.held.length);
	if (window.gate.held.length === 0) window.gate.match = undefined;
	for (const [socket, data, bytes] of held) {
		window.sentFrames.push(bytes);
		send.call(socket, data);
	}
};`;

/**
 * Chord's binary link codec (`packages/chord/src/link/binary.ts`), as far as counting needs it: a frame's first byte
 * is its kind (its index in `KINDS`: hold 1, release 2, call 3, follow 19) with flags in its three high bits (an
 * origin, a trace, old work), and the next field of a hold, a release, a call and a follow is an id (the hold's; the
 * call's), an unsigned LEB128 varint. A hold goes on with its contract's name (a length-prefixed string), its version
 * (a varint), its fingerprint (`FINGERPRINT` bytes) and its params (a part: its length doubled, plus one when
 * deflated, then its text).
 */
const KIND_BITS = 0x1f;
const HOLD = 1;
const RELEASE = 2;
const CALL = 3;
const FOLLOW = 19;
const FINGERPRINT = 8;

/**
 * One frame read: a release's, a call's and a follow's id; a hold's id, its contract's name and its params as JSON,
 * read field by field (any byte of an id, a version or a fingerprint may look like text). Page stand-ins read their
 * link's frames with it too (`page/frames.ts`).
 */
export function frameOf(bytes: Uint8Array): SentFrame {
	const kind = (bytes[0] ?? 0) & KIND_BITS;
	const [id, afterId] = varint(bytes, 1);
	if (kind === RELEASE) return { kind: "release", id };
	if (kind === CALL) return { kind: "call", id };
	if (kind === FOLLOW) return { kind: "follow", id };
	if (kind !== HOLD) return { kind: "other" };
	const [nameLength, nameAt] = varint(bytes, afterId);
	const [, afterVersion] = varint(bytes, nameAt + nameLength);
	const [prefix, paramsAt] = varint(bytes, afterVersion + FINGERPRINT);
	if (prefix % 2 === 1) return { kind: "other" }; // deflated params: a page's holds send none this big
	const text = (from: number, length: number) => new TextDecoder().decode(bytes.subarray(from, from + length));
	return { kind: "hold", id, contract: text(nameAt, nameLength), params: text(paramsAt, prefix / 2) };
}

/** The varint at `at` of `bytes`, and where the next field starts. */
function varint(bytes: Uint8Array, at: number): readonly [number, number] {
	let value = 0;
	let scale = 1;
	let next = at;
	for (; next < bytes.length; next++) {
		const byte = bytes[next]!;
		value += (byte & 0x7f) * scale;
		scale *= 0x80;
		if (byte < 0x80) return [value, next + 1];
	}
	return [value, next];
}
