// What the transcript shows, reported (target §18): an answer's row on screen while the page is visible reports the
// answer's time once it is newer than the last one reported, so whoever hosts the transcript writes the read mark (the
// transcript never does). Answers seen while scrolled up in history are older: nothing new is reported. One
// `IntersectionObserver` per transcript, over its scroller; a hidden page reports nothing until it shows again.

/** Tracks the answer rows on screen and reports the newest (see the file's head). */
export class ShownTracker {
	readonly #report: (answeredAt: number) => void;
	readonly #rows = new Map<Element, number>();
	readonly #onScreen = new Set<Element>();
	#observer: IntersectionObserver | undefined;
	#reported = 0;

	constructor(report: (answeredAt: number) => void) {
		this.#report = report;
		document.addEventListener("visibilitychange", this.#check);
	}

	/** Observes within `root` (the transcript's scroller) from now on. */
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
	watch(element: Element, answeredAt: number): () => void {
		this.#rows.set(element, answeredAt);
		this.#observer?.observe(element);
		return () => {
			this.#rows.delete(element);
			this.#onScreen.delete(element);
			this.#observer?.unobserve(element);
		};
	}

	/** Stops observing (the transcript is gone). */
	close(): void {
		this.#observer?.disconnect();
		document.removeEventListener("visibilitychange", this.#check);
	}

	readonly #check = (): void => {
		if (document.visibilityState !== "visible") return;
		let newest = this.#reported;
		for (const element of this.#onScreen) newest = Math.max(newest, this.#rows.get(element) ?? 0);
		if (newest === this.#reported) return;
		this.#reported = newest;
		this.#report(newest);
	};
}
