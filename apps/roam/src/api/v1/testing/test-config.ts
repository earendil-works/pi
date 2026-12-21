// A test's config: the reader a test host's runtime stands in with when the test reads no config file
// (`standInConfig`: every file at one generation with both layers absent, every report kept), the declared files'
// registry as the base serves it (`serveConfigFiles`), and the device policy's places of a test that does (`testAdmin`:
// a folder of the test's own, trusted as its user's), for the real reader `thingsHost` and `testServer` open with their
// `admin` option.

import type { FacetHost, PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { ConfigFiles, type ConfigState, type ServerConfig } from "@earendil-works/pi-roam/v1/server";
import { ATTACH_DECLARED, configCandidates } from "../../../config/config-file.ts";
import { type AdminPiConfig, type PiConfig, PiConfigFile } from "../../../config/pi-config.ts";
import { type AdminPlaces, NO_ADMIN } from "../../../config/places.ts";

/** A config reader with no file set anywhere (see the file's head). */
export function standInConfig(): ServerConfig {
	const piConfig = absent<PiConfig, AdminPiConfig>(PiConfigFile.name);
	return {
		piConfig,
		state: (file) => absent(file.name),
		attach: (file) => async () => ({ value: absent(file.name), detach: () => {} }),
		// Through `attach`: a test's copy giving its own states (`{ ...standInConfig(), attach }`) gives them to a
		// declared file's object too.
		[ATTACH_DECLARED](file) {
			return this.attach(file);
		},
		current: (_name, generation) => generation === GENERATION,
		report: (_name, report) => report.generation === GENERATION,
		reconcile: async () => {},
		check: async () => ({ files: [], checked: true }),
		reports: async () => [],
	};
}

/**
 * Serves the declared config files (`ConfigFiles`) on `host` as the base composes them: for a test's own `pi.server`
 * facet, so a plugin that declares a file and follows it loads there.
 */
export function serveConfigFiles(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(ConfigFiles, { compose: configCandidates });
}

/** The stand-in's one generation. */
const GENERATION = 1;

/** File `name`'s state with both layers absent: valid for any file's values (no value is read). */
function absent<T, A>(name: string): ConfigState<T, A> {
	return { name, generation: GENERATION, layers: { admin: { kind: "absent" }, pi: { kind: "absent" } }, problems: [] };
}

/**
 * The device policy's places of a test: its folder `admin.folder` (none: no device policy), trusted when the test's user
 * or root owns each element on the way (the folders above a test's own are root's).
 */
export function testAdmin(admin: { readonly folder: string } | undefined): AdminPlaces {
	if (admin === undefined) return NO_ADMIN;
	return {
		kind: "system",
		folder: admin.folder,
		store: { kind: "none" },
		rules: { kind: "posix", owners: [process.getuid!(), 0], groups: [process.getgid!(), 0] },
	};
}
