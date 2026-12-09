// A public key's type and fingerprint as OpenSSH shows them (`ssh-keygen -l`): the SHA-256 of the key's wire blob in
// unpadded base64. Pure, so the server computes it for what Settings shows without running `ssh-keygen`.

import { createHash } from "node:crypto";

/** A public key's type (`ssh-ed25519`, ...) and fingerprint (`SHA256:...`). */
export type KeyFingerprint = { readonly type: string; readonly fingerprint: string };

/** The type and fingerprint of `key`, a known-hosts or `authorized_keys` line's `<type> <base64>` (a comment after). */
export function fingerprintOf(key: string): KeyFingerprint {
	const [type = "", blob = ""] = key.trim().split(/\s+/);
	const digest = createHash("sha256").update(Buffer.from(blob, "base64")).digest("base64");
	return { type, fingerprint: `SHA256:${digest.replace(/=+$/, "")}` };
}
