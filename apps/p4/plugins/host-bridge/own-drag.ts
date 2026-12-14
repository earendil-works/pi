// The page's own drag over the page while the host carries it (`spec/README.md`, "Capabilities", `fileDrag`): a drag
// whose files the host took never reaches the page's web view, so the host says where it is (`over`) and where it was
// dropped (`drop`), and the page plays it there as a browser would, with the data its source put on it at its start:
// `dragenter` and `dragleave` as the element under the point changes (each the other's related target), `dragover` at
// each point, and the `drop`, each bubbling and cancelable, at the point in the viewport. The source's `dragend` stays
// the browser's own, at the drag's end.

import type { Point } from "./spec/schemas.ts";

/** The page's own drag over the page (see the file's head). */
export class OwnDrag {
	/** The drag's data by type, from its start; none while no drag is carried. */
	#data: ReadonlyMap<string, string> | undefined;
	/** The element the drag is over; none while it is off the page. */
	#under: Element | undefined;

	/** The drag carried from now on: its source's data by type. */
	start(data: ReadonlyMap<string, string>): void {
		this.#data = data;
		this.#under = undefined;
	}

	/** The drag is over the page at `at`, or left it (`null`). */
	over(at: Point | null): void {
		const data = this.#data;
		if (data === undefined) return;
		const under = at === null ? undefined : (document.elementFromPoint(at.x, at.y) ?? undefined);
		if (under !== this.#under) {
			if (this.#under !== undefined) fire("dragleave", this.#under, data, at, under);
			if (under !== undefined) fire("dragenter", under, data, at, this.#under);
			this.#under = under;
		}
		if (under !== undefined && at !== null) fire("dragover", under, data, at, undefined);
	}

	/** The drag was dropped on the page at `at`: the drop where it is, and the drag is over. */
	drop(at: Point): void {
		const data = this.#data;
		if (data === undefined) return;
		this.over(at);
		if (this.#under !== undefined) fire("drop", this.#under, data, at, undefined);
		this.stop();
	}

	/** Forgets the drag. */
	stop(): void {
		this.#data = undefined;
		this.#under = undefined;
	}
}

/** Fires drag event `type` at `target` carrying `data`, at `at` (none: no point), `related` its related target. */
function fire(
	type: "dragenter" | "dragover" | "dragleave" | "drop",
	target: Element,
	data: ReadonlyMap<string, string>,
	at: Point | null,
	related: Element | undefined,
): void {
	const transfer = new DataTransfer();
	for (const [kind, value] of data) transfer.setData(kind, value);
	transfer.effectAllowed = "copy";
	const point = at === null ? {} : { clientX: at.x, clientY: at.y };
	target.dispatchEvent(
		new DragEvent(type, {
			dataTransfer: transfer,
			bubbles: true,
			cancelable: true,
			composed: true,
			relatedTarget: related ?? null,
			...point,
		}),
	);
}
