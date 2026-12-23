// A host package's names, read once per test process as a server reads them once for its life. For the unchanging
// checkout, jobs of the same run also share successful browser reads. Tests edit copies, never the checkout or its
// dependencies: unlike the page build, Chord's HostExports returns just the names, no list of inputs to revalidate.

import { createHash } from "node:crypto";
import { dirname, join, sep } from "node:path";
import { HostExports, type HostResolution } from "@earendil-works/chord/plugins";
import { version as esbuildVersion } from "esbuild";
import { PLUGIN_HOSTS, ROOT } from "../../../install.ts";
import { SERVER_MODULES } from "../../../server.ts";
import { WORKER_MODULES } from "../../../worker.ts";
import { keep, readKept } from "./run-cache.ts";

// Like the server's NAMED_MODULES: Node already loaded these modules. Only the page needs a separate build to
// read its names, since its packages resolve with browser conditions.
const loaded = { ...SERVER_MODULES, ...WORKER_MODULES };

export const HOST_EXPORTS = new HostExports(PLUGIN_HOSTS, loaded);

type Read = ReturnType<HostExports["names"]>;

/** A test process's first browser read takes the names from the run's private folder or builds them as usual. */
export class RunHostExports extends HostExports {
	readonly #dir: string;
	readonly #browser = new Map<string, Read>();

	constructor(dir: string, resolution: HostResolution) {
		super(resolution, loaded);
		this.#dir = dir;
	}

	override names(specifier: string, platform: "node" | "browser"): Read {
		if (platform === "node") return super.names(specifier, platform);
		let read = this.#browser.get(specifier);
		if (read === undefined) {
			read = this.#shared(specifier);
			this.#browser.set(specifier, read);
		}
		return read;
	}

	async #shared(specifier: string): Read {
		const { dir, conditions } = this.resolution;
		const key = createHash("sha256")
			.update(JSON.stringify([process.version, esbuildVersion, dir, "browser", conditions, specifier]))
			.digest("hex");
		const path = join(this.#dir, `names-${key}`);
		const cached = await readKept<ReadonlySet<string>>(path, key);
		if (cached !== undefined) return cached;
		const names = await super.names(specifier, "browser");
		if (names !== undefined) await keep(path, key, names);
		return names;
	}
}

const job = process.env.PI_ROAM_TEST_JOB;
const entry = process.env.PI_ROAM_TEST_ENTRY;

/** For guarded checkout servers only, in the runner's job itself (not a copy's command the job launches). */
export const CHECKOUT_EXPORTS =
	job !== undefined && entry?.startsWith(`${ROOT}${sep}`) && entry === process.argv[1]
		? new RunHostExports(dirname(job), PLUGIN_HOSTS)
		: HOST_EXPORTS;
