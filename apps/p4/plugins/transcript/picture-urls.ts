// The bytes of one grid's pictures (a message's, a call result's) as blob URLs, by image reference: each asked of the
// feed once while the grid is drawn, also those the grid counts on its last cell instead of showing (the viewer steps
// through them), with its size (the reference's, else read from the decoded picture: the viewer lays a picture out
// before it loads). `close` cancels what is still loading and releases every URL: the grid leaves.

import { BACKGROUND_CONTEXT, reportError, withAbortSignal } from "@earendil-works/p4/v1";
import type { ImageReference } from "@earendil-works/p4/v1/sessions";
import type { FeedRef } from "./conversation-model.ts";

/** A loaded picture: its URL and its size in px. */
export type LoadedPicture = { readonly src: string; readonly width: number; readonly height: number };

/** The loaded pictures, by reference: a new map at each load, so a render reads it as one value. */
export type LoadedPictures = ReadonlyMap<ImageReference, LoadedPicture>;

/** One grid's pictures' URLs. */
export class PictureUrls {
	readonly #feed: Pick<FeedRef, "image">;
	readonly #abort = new AbortController();
	readonly #asked = new Set<ImageReference>();
	readonly #listeners = new Set<() => void>();
	#loaded: LoadedPictures = new Map();

	constructor(feed: Pick<FeedRef, "image">) {
		this.#feed = feed;
	}

	/** The pictures loaded so far. */
	readonly loaded = (): LoadedPictures => this.#loaded;

	/** Calls `listener` at each picture loaded; answers the undo. */
	readonly subscribe = (listener: () => void): (() => void) => {
		this.#listeners.add(listener);
		return () => this.#listeners.delete(listener);
	};

	/** Loads each of `images` not asked for yet. */
	want(images: readonly ImageReference[]): void {
		for (const image of images) {
			if (this.#asked.has(image)) continue;
			this.#asked.add(image);
			this.#load(image).catch((error: unknown) => {
				if (!this.#abort.signal.aborted) reportError("transcript: an image's bytes", error, BACKGROUND_CONTEXT);
			});
		}
	}

	/** Cancels what still loads and releases every URL. */
	close(): void {
		this.#abort.abort();
		for (const picture of this.#loaded.values()) URL.revokeObjectURL(picture.src);
		this.#loaded = new Map();
		this.#listeners.clear();
	}

	async #load(image: ImageReference): Promise<void> {
		const signal = this.#abort.signal;
		const bytes = await this.#feed.image(image.ref, withAbortSignal(signal, BACKGROUND_CONTEXT));
		if (signal.aborted) return;
		const src = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: image.mimeType }));
		const size =
			image.width !== null && image.height !== null ? { width: image.width, height: image.height } : undefined;
		let measured: { width: number; height: number };
		try {
			measured = size ?? (await measure(src));
		} catch (error) {
			URL.revokeObjectURL(src);
			throw error;
		}
		if (signal.aborted) {
			URL.revokeObjectURL(src);
			return;
		}
		this.#loaded = new Map(this.#loaded).set(image, { src, ...measured });
		for (const listener of this.#listeners) listener();
	}
}

/** A picture's size as its decoded bytes have it. */
async function measure(src: string): Promise<{ width: number; height: number }> {
	const picture = new Image();
	picture.src = src;
	await picture.decode();
	return { width: picture.naturalWidth, height: picture.naturalHeight };
}
