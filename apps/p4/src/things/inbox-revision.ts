// The Inbox's revision (`RequestInbox.revision`): the newest change to a person's requests, and the access revision
// (roles, places, policy: who may read what), joined. The page tells the two apart: a change of access alone may hide
// what a request showed, so nothing read before it stays shown.

/** The revision for a person's newest request change `newest` (none: no requests) and the access revision `access`. */
export function inboxRevision(newest: string | undefined, access: string): string {
	return newest === undefined ? "" : `${newest}:${access}`;
}

/** The access part of an Inbox revision (`""` for a person with no requests): both parts are ids without a colon. */
export function accessOf(revision: string): string {
	return revision.slice(revision.indexOf(":") + 1);
}
