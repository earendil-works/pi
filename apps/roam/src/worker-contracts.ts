// Whether a session's worker speaks with this server. A worker loads the base's code from disk when it starts, the
// server loaded its own when it started: code updated in between (a pull, an install over the running one) may give the
// worker other contracts than the server serves. Its agent would then wait for the session's settings in vain and
// answer "no model"; so the server names its contracts in the worker's start and a worker with others says `outdated`
// and exits (`runWorker`), and the session tells people that Pi needs a restart (`WorkerRefusals`).
//
// Only what every session's agent needs is compared: another contract that changed fails where it is used, and no
// session is kept from running for it. Plugins' contracts come with the scripts the server sends, so they always match.

import { ThingKindsView, Workspace } from "@earendil-works/pi-roam/v1";

/** The base's contracts no session's agent runs without: its place and the kinds' tools. */
const NEEDED = [Workspace, ThingKindsView];

/** This process's versions of them, as one text both sides compare. */
export function workerContracts(): string {
	return NEEDED.map(({ name, version, fingerprint }) => `${name}@${version}:${fingerprint}`).join(" ");
}
