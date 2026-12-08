// `SshHostKeyScan { workspace }` on the server: reads the keys a host presents (pi-env's `scanHostKey`, against a
// throwaway known-hosts file: nothing is trusted here) for the Make and Settings forms, which show the fingerprints for
// the person to compare. A scan is a network probe from the server's machine to wherever the caller names, so it is
// admitted, live, only for a person who may make an SSH host in that workspace (an Editor there): the make's own rule.

import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	type Admission,
	type AdmitSelf,
	allow,
	constant,
	deny,
	type FacetHost,
	invalid,
	type P4Principal,
	type Watchable,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { callerOfPrincipal, givesTo, scanHostKey } from "@earendil-works/p4/v1/server";
import { SshHost, SshHostKeyScan } from "./contract.ts";
import { messages } from "./messages.ts";

/** Serves `SshHostKeyScan` on `host`. */
export function serveHostKeys(host: FacetHost<P4Principal>): void {
	host.serve(
		SshHostKeyScan,
		() => ({
			scan: async ({ host: name, user, port }) => {
				const target = {
					host: name,
					...(user === undefined ? {} : { user }),
					...(port === undefined ? {} : { port }),
					// Unused: the scan writes the keys it saw to a temporary file of its own.
					knownHostsFile: join(tmpdir(), "p4-ssh-scan-known-hosts"),
					hostKeyAlias: SCAN_ALIAS,
				};
				const scanned = await scanHostKey(target).catch((error: unknown) => {
					throw invalid("args", `ssh: no host key from ${name}: ${String(error)}`, {
						message: messages.message("noHostKey"),
					});
				});
				// Each line is `<alias> <type> <key>`: the type and key are what a make trusts.
				const keys = scanned.lines.map((line) => line.trim().split(/\s+/).slice(1, 3).join(" "));
				return { keys, fingerprints: scanned.fingerprints };
			},
		}),
		{ admit: admitMaker },
	);
}

/** The alias a scan's keys are written under, in its own temporary file. */
const SCAN_ALIAS = "p4-ssh-scan";

/** The denial of a caller who may not make an SSH host there. */
const NO_MAKE: Admission<never> = deny("ssh: may not make SSH hosts here", messages.message("noMake"));

/** A maker's admission: one value, so an unchanged one re-admits nobody. */
const MAKER: Admission<Record<string, never>> = allow({});

/** `SshHostKeyScan`'s admission: a person whose answer on `workspace` offers SSH hosts to make, live. */
function admitMaker(
	{ workspace }: { readonly workspace: WorkspaceId },
	principal: P4Principal,
	self: AdmitSelf,
): Watchable<Admission<Record<string, never>>> {
	const caller = callerOfPrincipal(principal);
	if (caller.kind !== "person") return constant(NO_MAKE);
	const answers = givesTo(self, workspace, caller);
	return self.derive([answers], ([answers]) => {
		// `workspace` is the caller's text: an inherited property of the answers object is no answer.
		const makes = Object.hasOwn(answers, workspace) ? answers[workspace]?.makes : undefined;
		return makes?.includes(SshHost.name) === true ? MAKER : NO_MAKE;
	});
}
