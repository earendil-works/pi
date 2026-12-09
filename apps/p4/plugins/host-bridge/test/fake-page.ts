// A page's globals in Node for the bridges' own rules (`handshake.test.ts`, `transport.test.ts`,
// `signed-out.test.ts`): the window's listeners, frames the test steps, and the first contentful paint the test
// reports. What a browser does with the bridges is the browser suites'.

/** A listener the code under test added to the window. */
type Listener = (event: unknown) => void;

/** The page's globals, installed until `uninstall`. */
export class FakePage {
	readonly #listeners = new Map<string, Set<Listener>>();
	#frames = new Map<number, () => void>();
	#nextFrame = 1;
	#paints: (() => void)[] = [];
	#painted = false;
	/** What the globals were before, to put back. */
	readonly #before = new Map<string, PropertyDescriptor | undefined>();

	constructor() {
		const page = this;
		this.#set("addEventListener", (type: string, listener: Listener) => this.#of(type).add(listener));
		this.#set("removeEventListener", (type: string, listener: Listener) => this.#of(type).delete(listener));
		this.#set("requestAnimationFrame", (callback: () => void) => {
			const id = this.#nextFrame++;
			this.#frames.set(id, callback);
			return id;
		});
		this.#set("cancelAnimationFrame", (id: number) => this.#frames.delete(id));
		this.#set(
			"PerformanceObserver",
			class {
				static readonly supportedEntryTypes = ["paint"];
				readonly #seen: () => void;
				constructor(callback: (list: { getEntriesByName(name: string): unknown[] }, observer: unknown) => void) {
					this.#seen = () => callback({ getEntriesByName: () => [{}] }, this);
				}
				observe(): void {
					if (page.#painted) queueMicrotask(this.#seen);
					else page.#paints.push(this.#seen);
				}
				disconnect(): void {
					page.#paints = page.#paints.filter((seen) => seen !== this.#seen);
				}
			},
		);
	}

	/** Takes the globals away again. */
	uninstall(): void {
		for (const [name, before] of this.#before) {
			if (before === undefined) Reflect.deleteProperty(globalThis, name);
			else Object.defineProperty(globalThis, name, before);
		}
	}

	/** Dispatches `event` of `type` to the window's listeners. */
	dispatch(type: string, event: object = {}): void {
		for (const listener of [...this.#of(type)]) listener(event);
	}

	/** The listeners of `type` on the window. */
	listeners(type: string): number {
		return this.#of(type).size;
	}

	/** The document is hidden (`pagehide`), into the back-forward cache. */
	hide(): void {
		this.dispatch("pagehide", { persisted: true });
	}

	/** The document is restored from the back-forward cache (`pageshow`). */
	restore(): void {
		this.dispatch("pageshow", { persisted: true });
	}

	/** The page's first contentful paint is reported. */
	paint(): void {
		this.#painted = true;
		const paints = this.#paints;
		this.#paints = [];
		for (const seen of paints) seen();
	}

	/** Runs `count` frames, each with the tasks its callbacks queued. */
	async frames(count: number): Promise<void> {
		for (let i = 0; i < count; i++) {
			const due = [...this.#frames.values()];
			this.#frames = new Map();
			for (const callback of due) callback();
			await new Promise((done) => setTimeout(done, 0));
		}
	}

	#of(type: string): Set<Listener> {
		const listeners = this.#listeners.get(type) ?? new Set<Listener>();
		this.#listeners.set(type, listeners);
		return listeners;
	}

	#set(name: string, value: unknown): void {
		this.#before.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
		Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
	}
}
