// Who may own and write what a config layer reads: every file, link and folder on the way to a source. A device
// policy's elements must be root's (macOS also the `admin` group's) and writable by nobody else; the Pi's own must be
// the user's or root's, not writable by others (group write only by the user's private group). A sticky folder others
// write to (`/nix/store`, `/tmp`) passes only as a way through to an entry a trusted owner holds: nobody but that
// owner (or root) replaces it there. A folder that is listed (`pi.d/`) is never let through that way: others could add
// new entries.

import type { Owners } from "./places.ts";

/** The facts of an element the rules judge: its owner, group and mode bits. */
export type Ownership = { readonly uid: number; readonly gid: number; readonly mode: number };

/** What an element is to the rules. */
export type Role = "file" | "link" | "listing" | "traversed";

/** Why an element is not trusted, value-free (its path, owner and mode); `undefined` when it is. */
export function distrust(role: Role, element: Ownership, rules: Owners, next?: Ownership): string | undefined {
	if (rules.kind === "unchecked") return undefined;
	const { uid, gid, mode } = element;
	const shown = `owned by uid ${uid}, mode ${(mode & 0o7777).toString(8)}`;
	if (!rules.owners.includes(uid)) return `${shown}: not owned by ${ownersText(rules)}`;
	// A link's mode bits mean nothing (Linux gives 0777); the folder holding it is judged as traversed.
	if (role === "link") return undefined;
	const othersWrite = (mode & 0o002) !== 0;
	const groupWrite = (mode & 0o020) !== 0 && !rules.groups.includes(gid);
	if (!othersWrite && !groupWrite) return undefined;
	const sticky = (mode & 0o1000) !== 0;
	if (role === "traversed" && sticky && next !== undefined && rules.owners.includes(next.uid)) return undefined;
	const who = othersWrite ? "others" : `group ${gid}`;
	return `${shown}: ${who} may write it; chmod ${othersWrite ? "o-w" : "g-w"} it`;
}

/** Who the rules let own an element, in words. */
function ownersText(rules: Extract<Owners, { kind: "posix" }>): string {
	return rules.owners.length === 1 && rules.owners[0] === 0 ? "root" : `uid ${rules.owners.join(" or ")}`;
}
