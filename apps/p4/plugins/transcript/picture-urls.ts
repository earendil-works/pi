// The bytes of a transcript's pictures (a message's, a call result's) as blob URLs, by image reference, one store per
// transcript and per steps view: each picture asked of the feed once while something holds it, with its size (the
// reference's, else read from the decoded picture: the viewer lays a picture out before it loads). A grid holds its
// pictures while it is drawn, also those it counts on its last cell (the viewer steps through them); the viewer holds
// the gallery it shows while it is open, so a grid the list unmounts meanwhile takes no picture from it. A picture no
// one holds is let go after the holds of the current task (a grid drawn again releases and holds in one commit): its
// load cancelled, its URL released. A picture whose load failed stays failed until `retry` (the reader's Retry on its
// cell) asks for it again. `close` lets every picture go: the transcript leaves. A picture's bytes are asked through the
// `overlap` of the component that holds it first, or retries it (`useAction`: the pictures load together).

import { reportError, withAbortSignal } from "@earendil-works/p4/v1";
import type { ImageReference } from "@earendil-works/p4/v1/sessions";
import type { FeedRef, Run } from "./conversation-model.ts";

/** A picture as the store has it: loading, loaded with its URL and size, or failed. */
export type PictureState =
	| { readonly kind: "loading" }
	| { readonly kind: "loaded"; readonly src: string; readonly width: number; readonly height: number }
	| { readonly kind: "failed" };

/** One picture's entry: its state, its holders, the abort of its load. */
type Entry = { state: PictureState; holds: number; readonly abort: AbortController };

/** A transcript's pictures' URLs. */
export class PictureUrls {
	readonly #feed: Pick<FeedRef, "image">;
	readonly #entries = new Map<ImageReference, Entry>();
	readonly #listeners = new Set<() => void>();
	readonly #states = new WeakMap<readonly ImageReference[], readonly PictureState[]>();
	#gallery: (() => void) | undefined;

	constructor(feed: Pick<FeedRef, "image">) {
		this.#feed = feed;
	}

	/**
	 * The states of `images`, in order: the same array while none of them changed (a grid's snapshot, so it renders
	 * again only for its own pictures).
	 */
	readonly statesOf = (images: readonly ImageReference[]): readonly PictureState[] => {
		const cached = this.#states.get(images);
		if (cached?.every((state, index) => state === this.state(images[index]!))) return cached;
		const states = images.map((image) => this.state(image));
		this.#states.set(images, states);
		return states;
	};

	/** Calls `listener` at each change of a picture's state; answers the undo. */
	readonly subscribe = (listener: () => void): (() => void) => {
		this.#listeners.add(listener);
		return () => this.#listeners.delete(listener);
	};

	/** `image`'s state now (loading while nothing asked for it yet). */
	state(image: ImageReference): PictureState {
		return this.#entries.get(image)?.state ?? LOADING;
	}

	/** Holds `images`, loading each not held yet through `run`; answers the release. */
	hold(images: readonly ImageReference[], run: Run): () => void {
		for (const image of images) {
			const entry = this.#entries.get(image);
			if (entry !== undefined) {
				entry.holds++;
				continue;
			}
			this.#start(image, 1, run);
		}
		let released = false;
		return () => {
			if (released) return;
			released = true;
			for (const image of images) {
				const entry = this.#entries.get(image);
				if (entry !== undefined) entry.holds--;
			}
			// After the task: a grid drawn again releases and holds again in one commit.
			queueMicrotask(() => this.#sweep(images));
		};
	}

	/** Asks for `image` again through `run` after its load failed (the reader's Retry), for those holding it. */
	retry(image: ImageReference, run: Run): void {
		const entry = this.#entries.get(image);
		if (entry?.state.kind !== "failed") return;
		this.#start(image, entry.holds, run);
		this.#changed();
	}

	/** Holds `images` (each not held yet loaded through `run`) as the open viewer's gallery, letting the previous one go. */
	showing(images: readonly ImageReference[], run: Run): void {
		const before = this.#gallery;
		this.#gallery = this.hold(images, run);
		before?.();
	}

	/** Lets the gallery go: the viewer closed. */
	closeGallery(): void {
		const before = this.#gallery;
		this.#gallery = undefined;
		before?.();
	}

	/** Lets every picture go. */
	close(): void {
		for (const entry of this.#entries.values()) drop(entry);
		this.#entries.clear();
		this.#listeners.clear();
	}

	/** Loads `image` through `run` into a new entry of `holds` holders. */
	#start(image: ImageReference, holds: number, run: Run): void {
		const made: Entry = { state: LOADING, holds, abort: new AbortController() };
		this.#entries.set(image, made);
		this.#load(image, made, run).catch((error: unknown) => this.#failed(made, error));
	}

	async #load(image: ImageReference, entry: Entry, run: Run): Promise<void> {
		const signal = entry.abort.signal;
		const bytes = await run((ctx) => this.#feed.image(image.ref, withAbortSignal(signal, ctx)));
		if (signal.aborted) return;
		if (bytes.kind === "failed") return this.#failed(entry, bytes.error);
		const src = URL.createObjectURL(new Blob([bytes.value as Uint8Array<ArrayBuffer>], { type: image.mimeType }));
		let size: { width: number; height: number };
		try {
			size =
				image.width !== null && image.height !== null
					? { width: image.width, height: image.height }
					: await measure(src);
		} catch (error) {
			URL.revokeObjectURL(src);
			throw error;
		}
		if (signal.aborted) {
			URL.revokeObjectURL(src);
			return;
		}
		entry.state = { kind: "loaded", src, ...size };
		this.#changed();
	}

	/** Marks `entry`'s picture failed (`error`: why) unless its load was cancelled. */
	#failed(entry: Entry, error: unknown): void {
		if (entry.abort.signal.aborted) return;
		entry.state = FAILED;
		this.#changed();
		reportError("transcript: an image's bytes", error);
	}

	/** Lets go each of `images` no one holds any more. */
	#sweep(images: readonly ImageReference[]): void {
		for (const image of images) {
			const entry = this.#entries.get(image);
			if (entry === undefined || entry.holds > 0) continue;
			drop(entry);
			this.#entries.delete(image);
		}
	}

	#changed(): void {
		for (const listener of this.#listeners) listener();
	}
}

/** Nothing loaded yet. */
const LOADING: PictureState = { kind: "loading" };

/** The picture's bytes could not be had. */
const FAILED: PictureState = { kind: "failed" };

/** Cancels an entry's load and releases its URL. */
function drop(entry: Entry): void {
	entry.abort.abort();
	if (entry.state.kind === "loaded") URL.revokeObjectURL(entry.state.src);
}

/** A picture's size as its decoded bytes have it. */
async function measure(src: string): Promise<{ width: number; height: number }> {
	const picture = new Image();
	picture.src = src;
	await picture.decode();
	return { width: picture.naturalWidth, height: picture.naturalHeight };
}
