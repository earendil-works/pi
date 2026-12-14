// The files a drag out of the page carries to the host (`spec/README.md`, "Capabilities", `fileDrag`): the page offers
// them in `dragstart` (`offer`: each by an id of this drag's and its name), and answers the host's `download` asks
// about its latest drag's files with each one's download address, made when asked (`ask`), or `null`. A later drag's
// offer replaces the files; `stop` (the visit's end, or a host no longer speaking `fileDrag`) forgets them.

import { checkValue } from "@earendil-works/p4/v1";
import { DRAG_FILES_MAX, FileName, type PageMessage } from "./spec/schemas.ts";

/** A file a drag carries: the name the host writes it as, and its download address, made when the host asks. */
export type OfferedFile = { readonly name: string; readonly url: () => Promise<string> };

/** The page's side of `fileDrag`, sending its `drag` and `download` messages through `send`. */
export class FileDrag {
	readonly #send: (message: FileDragMessage) => void;
	/** The latest drag's files by id; none before a drag and after `stop`. */
	#files: ReadonlyMap<string, OfferedFile> = new Map();
	/** The drags offered so far: each drag's ids start with its number, so an ask about an earlier one finds none. */
	#drags = 0;
	/** The stops so far: an address made after a stop answers an ask of a visit that ended, and goes nowhere. */
	#stops = 0;

	constructor(send: (message: FileDragMessage) => void) {
		this.#send = send;
	}

	/**
	 * Offers the files of the drag starting now: the first `DRAG_FILES_MAX` whose names a host can write (none: the drag
	 * carries no file, and the host none of an earlier drag's); whether it offered any.
	 */
	offer(files: readonly OfferedFile[]): boolean {
		this.#drags += 1;
		const named = files.filter(({ name }) => checkValue(FileName, name) === undefined);
		const offered = named.slice(0, DRAG_FILES_MAX).map((file, at) => [`${this.#drags}.${at + 1}`, file] as const);
		this.#files = new Map(offered);
		if (offered.length === 0) return false;
		this.#send({ kind: "drag", files: offered.map(([file, { name }]) => ({ file, name })) });
		return true;
	}

	/** Answers the host's ask numbered `ask` for file `file`'s address: `null` for a file of no drag, or a failure. */
	ask(ask: number, file: string): void {
		const offered = this.#files.get(file);
		if (offered === undefined) {
			this.#send({ kind: "download", ask, url: null });
			return;
		}
		const stops = this.#stops;
		const answer = (url: string | null) => {
			if (this.#stops === stops) this.#send({ kind: "download", ask, url });
		};
		// A refusal (the file gone, Use withdrawn) or a lost link: the host says the file couldn't be had.
		offered.url().then(answer, () => answer(null));
	}

	/** Forgets the latest drag's files: asks about them answer `null` from now on. */
	stop(): void {
		this.#files = new Map();
		this.#stops += 1;
	}
}

/** What `FileDrag` sends, without the bridge's version. */
export type FileDragMessage =
	| Omit<Extract<PageMessage, { readonly kind: "drag" }>, "version">
	| Omit<Extract<PageMessage, { readonly kind: "download" }>, "version">;
