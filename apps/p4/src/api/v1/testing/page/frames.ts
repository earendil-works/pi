// What a page stand-in's page sends its server (`PageStandIns.frames`): the page's end of the in-memory link, recording
// every frame it sends as the browser driver records a page's socket (`../frames.ts`): holds (id, contract, params),
// releases, calls and follows, in the order sent, read with the same codec reading; and a gate that holds frames back,
// from the first one naming a text on, in order, until the test lets them go, so an answer stays outstanding for as
// long as a case needs, with no timing of its own. The frames are the ones Chord's link carries between the two real
// hosts, the same a socket would.

import type { Link } from "@earendil-works/chord";
import { frameOf, type SentFrame, type SentHold } from "../frames.ts";

/** What a page stand-in's page sent, and the gate (see the file's head). */
export type StandInFrames = {
	/** Every frame the page sent since it started (those the gate let go), in order. */
	sent(): readonly SentFrame[];
	/** The holds among them, in order. */
	holds(): readonly SentHold[];
	/** Holds back every frame the page sends from the first one naming `text` on (`""`: every one), until `release`. */
	gate(text: string): void;
	/** The frames the gate holds back now, in order. */
	held(): readonly SentFrame[];
	/**
	 * Sends the frames the gate held back, in order, and holds back no more; with `count`, only the first `count` of
	 * them, the rest (and every frame after them) still held.
	 */
	release(count?: number): void;
};

/** The page's end of the link, `inner`, recording what it sends and gating it: the link and its frames. */
export function recordedLink(inner: Link): { readonly link: Link; readonly frames: StandInFrames } {
	const sent: Uint8Array[] = [];
	const gate: { match: string | undefined; held: Uint8Array[] } = { match: undefined, held: [] };
	const decoder = new TextDecoder();
	const link: Link = {
		send: (message) => {
			if (gate.held.length > 0 || (gate.match !== undefined && decoder.decode(message).includes(gate.match))) {
				gate.held.push(message);
				return;
			}
			sent.push(message);
			inner.send(message);
		},
		onMessage: (listener) => inner.onMessage(listener),
		close: () => inner.close(),
		onClose: (listener) => inner.onClose(listener),
	};
	const frames: StandInFrames = {
		sent: () => sent.map(frameOf),
		holds: () => sent.map(frameOf).flatMap((frame) => (frame.kind === "hold" ? [frame] : [])),
		gate: (text) => {
			gate.match = text;
		},
		held: () => gate.held.map(frameOf),
		release: (count) => {
			const released = gate.held.splice(0, count ?? gate.held.length);
			if (gate.held.length === 0) gate.match = undefined;
			for (const message of released) {
				sent.push(message);
				inner.send(message);
			}
		},
	};
	return { link, frames };
}
