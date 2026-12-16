// A test host whose secrets plugin keeps a file vault, for the built-ins' tests of what uses it (the secrets plugin's
// own, the providers plugin's): the things plugin's test host (`world`, its store a file in a data directory of its
// own) with the base's runtime as far as those plugins read it (the machine, the data directory the file vault keeps its
// key beside, the host once it is up, a home when a test names one) and the test's facets, started once Pi's file vault
// is made; `stop` keeps the directory, so a next world on the same `root` is a restart on the same store and vault.

import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type FolderPath,
	type P4Principal,
	type PluginFacet,
	until,
} from "@earendil-works/p4/v1";
import { FileVaultKind } from "@earendil-works/p4/v1/secrets";
import { OneThing, ServerRuntime } from "@earendil-works/p4/v1/server";
import { standInConfig, within } from "@earendil-works/p4/v1/testing";
import { serveConfigFiles } from "./config-files-stand-in.ts";
import { type World, world } from "./things/world.ts";

/** A vault world: its test host, the folder it lives in (its data directory inside), its stop and its close. */
export type VaultWorld = {
	readonly w: World;
	readonly root: string;
	/** Closes the host, keeping the folder: a next `vaultWorld` on `root` is a restart. */
	stop(): Promise<void>;
	/** Closes the host and removes the folder. */
	close(): Promise<void>;
};

/** A new folder for a vault world, named after `prefix`. */
export function vaultRoot(prefix: string): Promise<string> {
	return mkdtemp(join(tmpdir(), `${prefix}-`));
}

/**
 * Starts a vault world in `root` with `facets` after the base's runtime (`home`: This device's home, for a plugin that
 * reads it; `modelCatalogOrigin`: where the providers plugin fetches live model catalogs, none by default); a start
 * that fails closes what it started and removes `root`.
 */
export async function vaultWorld(
	root: string,
	facets: readonly PluginFacet<P4Principal>[],
	options: { readonly home?: FolderPath; readonly modelCatalogOrigin?: string } = {},
): Promise<VaultWorld> {
	const dataDir = join(root, "data");
	let w: World | undefined;
	const close = async () => {
		try {
			await w?.close(context);
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	};
	const runtime = defineFacet((host) => {
		serveConfigFiles(host);
		host.serve(ServerRuntime, {
			// The things plugin reads the machine, the secrets plugin the data directory, the providers plugin the host
			// after startup, the cache directory and the catalogs' origin (none unless a test names its stand-in), the
			// sessions plugin's store the home (a session's folder).
			compose: () =>
				({
					machine: { user: "ann", hostname: "test" },
					config: standInConfig(),
					dataDir,
					cacheDir: join(root, "cache"),
					modelCatalogOrigin: options.modelCatalogOrigin ?? null,
					get host() {
						return w!.host;
					},
					...(options.home === undefined ? {} : { home: options.home }),
				}) as unknown as ServerRuntime,
		});
	});
	try {
		await mkdir(dataDir, { mode: 0o700, recursive: true });
		w = await world(context, [{ name: "pi.server", facet: runtime }, ...facets], {
			at: join(dataDir, "store.sqlite"),
		});
		// The vault's make can run as the world loads, before the world has returned its host.
		await w.host.root(
			async (ctx) => {
				const vault = await ctx.get(OneThing, { kind: FileVaultKind.name });
				await until(vault.thing, (thing) => thing !== "", ctx);
			},
			within("the test's file vault", context),
		);
	} catch (error) {
		await close();
		throw error;
	}
	const started = w;
	return { w: started, root, stop: () => started.close(context), close };
}
