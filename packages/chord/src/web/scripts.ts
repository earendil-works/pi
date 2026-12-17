/// <reference lib="dom" />
// A page's plugin scripts (slice 11 §2, decision "Slice 11's points" (P2)): scripts that register themselves through
// `chordFacet`, loaded with `<script src>` (no `eval` under the page's CSP). The combined file's scripts ran before the
// base bundle and queued (the page's bootstrap); later ones are fetched one each and resolve the fetch that asked for
// them. The plugins' stylesheets are `styles.ts`'s.

import type { FacetFunction, RegisteredScript, ScriptEntry } from "../surfaces/index.ts";
import { REGISTER } from "../surfaces/index.ts";

/**
 * What the page's bootstrap left: the base bundle's hash, the stylesheet of each plugin's script in the combined file
 * (by plugin), how each stylesheet's load ended so far (by `href`) and the listener recording it, and the scripts the
 * combined file registered (the page's start takes them out: the bootstrap stays on `globalThis`).
 */
export type PageBootstrap = {
	readonly base: string;
	readonly styles: Readonly<Record<string, string>>;
	readonly links: Readonly<Record<string, "load" | "error">>;
	readonly watching: (event: Event) => void;
	readonly queued: (readonly [string, string, FacetFunction])[];
};

/**
 * Takes the scripts the combined file registered out of `bootstrap`, once, after `PageScripts` took registration over
 * (nothing queues after it): the client evaluates them, and nothing of the page keeps them, so a replaced plugin's
 * first script goes with its generation.
 */
export function takeQueued(bootstrap: PageBootstrap): RegisteredScript[] {
	return bootstrap.queued.splice(0).map(([plugin, digest, run]) => ({ plugin, digest, run }));
}

/** The page's plugin scripts: fetches of those after the ones it started with. */
export class PageScripts {
	/** Fetches waiting for their script to register, by plugin and digest. */
	readonly #waiting = new Map<string, (script: RegisteredScript) => void>();

	/** Takes over registration from the bootstrap: from now on a script that registers resolves its fetch. */
	constructor() {
		(globalThis as Record<string, unknown>)[REGISTER] = (plugin: string, digest: string, run: FacetFunction) => {
			this.#waiting.get(`${plugin}\0${digest}`)?.({ plugin, digest, run });
		};
	}

	/** Loads `entry`'s script with a `<script src>`; resolves once it registered, rejects when it does not load. */
	fetch(entry: ScriptEntry): Promise<RegisteredScript> {
		const key = `${entry.name}\0${entry.digest}`;
		return new Promise<RegisteredScript>((resolve, reject) => {
			const element = document.createElement("script");
			const done = (): void => {
				this.#waiting.delete(key);
				element.remove();
			};
			this.#waiting.set(key, (script) => {
				done();
				resolve(script);
			});
			element.addEventListener("error", () => {
				done();
				reject(new Error(`plugin "${entry.name}": its script ${entry.url} did not load`));
			});
			// A script that loaded without registering (a wrong file) never resolves its own key: refused on load.
			element.addEventListener("load", () => {
				if (!this.#waiting.has(key)) return;
				done();
				reject(new Error(`plugin "${entry.name}": ${entry.url} did not register ${entry.digest}`));
			});
			element.src = entry.url;
			document.head.append(element);
		});
	}
}
