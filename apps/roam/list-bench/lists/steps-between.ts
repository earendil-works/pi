// Draws the steps between two of the page's frames (Safari gives a page 60 a second, also on a display that shows 120): after each step
// of a held wheel (`held-wheel.ts`) the element it moves runs on by an animation of its transform for the length of a frame,
// which the compositor draws by itself. What is seen is one unbroken line: each run starts where the last one stands.
//
// While it runs, WebKit paints everything in the element's layers, in view or not: only for a list with few rows in the page.

/** A page frame, and the longest a run lasts where the next one is late. */
const FRAME_MS = 1000 / 60;
/** A step larger than this share of the view isn't drawn out: nobody follows it, and what comes next may not be painted. */
const LARGEST = 0.3;

export class StepsBetween {
	readonly #element: HTMLElement;
	/** How much of a step is run ahead: 0 arrives where the page is a frame later, 1 is a frame before it. */
	readonly #lead: number;
	#run: { readonly animation: Animation; readonly from: number; readonly to: number; readonly began: number } | undefined;

	constructor(element: HTMLElement, lead: number) {
		this.#element = element;
		this.#lead = lead;
	}

	/** How far from its place the element is seen now. */
	get offset(): number {
		if (this.#run === undefined) return 0;
		const { from, to, began } = this.#run;
		return from + (to - from) * Math.max(0, Math.min(1, (performance.now() - began) / FRAME_MS));
	}

	/** The page moved what the element holds by `by` px up the screen, in this frame (0: it came to rest). */
	to(by: number, view: number): void {
		const from = this.offset + by;
		const ahead = Math.abs(by) > LARGEST * view ? 0 : -by * this.#lead;
		if (Math.abs(from) > LARGEST * view) return this.stop();
		const before = this.#run?.animation;
		if (Math.abs(from) < 0.25 && Math.abs(ahead) < 0.25) return this.stop();
		const animation = this.#element.animate(
			{ transform: [`translateY(${from}px)`, `translateY(${ahead}px)`] },
			{ duration: FRAME_MS, easing: "linear", fill: "forwards" },
		);
		this.#run = { animation, from, to: ahead, began: performance.now() };
		before?.cancel();
	}

	/** Whether the element isn't at its place, or runs. */
	get running(): boolean {
		return this.#run !== undefined;
	}

	stop(): void {
		this.#run?.animation.cancel();
		this.#run = undefined;
	}
}
