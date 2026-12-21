// What the transcript shows, reported (target §18), so its host writes the read mark (the transcript never does).
// Only an answer newer than the last reported counts, so answers seen scrolled up in history report nothing; a hidden
// page reports nothing until it shows again. One `IntersectionObserver` per transcript, over its scroller. The tracker
// attaches only while `listen`ed (from an effect), nothing when made.

import type { EpochMs } from "@earendil-works/pi-roam/v1";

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
