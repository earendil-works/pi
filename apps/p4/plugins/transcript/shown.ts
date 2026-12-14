// What the transcript shows, reported (target §18): an answer's row on screen while the page is visible reports the
// answer's time once it is newer than the last one reported, so whoever hosts the transcript writes the read mark (the
// transcript never does). Answers seen while scrolled up in history are older: nothing new is reported. One
// `IntersectionObserver` per transcript, over its scroller (`root`, from the scroller's ref); a hidden page reports
// nothing until it shows again, which it hears while `listen`ed (from an effect: made, the tracker attaches nothing).

import type { EpochMs } from "@earendil-works/p4/v1";

/** Tracks the answer rows on screen and reports the newest (see the file's head). */
export class ShownTracker {
	readonly #report: (answeredAt: EpochMs) => void;
	readonly #rows = new Map<Element, EpochMs>();
	readonly #onScreen = new Set<Element>();
	#observer: IntersectionObserver | undefined;
	/** The newest answer reported (`undefined`: none yet). */
	#reported: EpochMs | undefined;

	constructor(report: (answeredAt: EpochMs) => void) {
		this.#report = report;
	}

	/** Hears the page show again (it reports what showed meanwhile); the returned function stops. */
	listen(): () => void {
		document.addEventListener("visibilitychange", this.#check);
		return () => document.removeEventListener("visibilitychange", this.#check);
	}

	/** Observes within `root` (the transcript's scroller) from now on; `null`: no more (the scroller is gone). */
	root(root: Element | null): void {
		this.#observer?.disconnect();
		this.#observer = undefined;
		this.#onScreen.clear();
		if (root === null) return;
		this.#observer = new IntersectionObserver(
			(entries) => {
				for (const entry of entries) {
					if (entry.isIntersecting) this.#onScreen.add(entry.target);
					else this.#onScreen.delete(entry.target);
				}
				this.#check();
			},
			{ root },
		);
		for (const element of this.#rows.keys()) this.#observer.observe(element);
	}

	/** Watches answer row `element`, its answer written at `answeredAt`; the returned function stops. */
	watch(element: Element, answeredAt: EpochMs): () => void {
		this.#rows.set(element, answeredAt);
		this.#observer?.observe(element);
		return () => {
			this.#rows.delete(element);
			this.#onScreen.delete(element);
			this.#observer?.unobserve(element);
		};
	}

	readonly #check = (): void => {
		if (document.visibilityState !== "visible") return;
		let newest = this.#reported;
		for (const element of this.#onScreen) {
			const at = this.#rows.get(element);
			if (at !== undefined && (newest === undefined || at > newest)) newest = at;
		}
		if (newest === this.#reported || newest === undefined) return;
		this.#reported = newest;
		this.#report(newest);
	};
}
