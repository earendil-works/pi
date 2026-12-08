// A key Pi makes for an SSH host: an ed25519 key pair made in memory, the private key in OpenSSH's own format
// (`openssh-key-v1`, unencrypted: the vault encrypts it) as the bytes `ssh-add` reads on stdin, the public key as an
// `authorized_keys` line. Nothing touches the disk; the caller puts the private key into the vault and clears it.

import { generateKeyPairSync, randomBytes } from "node:crypto";

/** A key pair Pi made: the private key's bytes (OpenSSH format) and the public key's `authorized_keys` line. */
export type ManagedKey = { readonly privateKey: Uint8Array; readonly publicKey: string };

/** Makes a new ed25519 key pair, its comment `comment` (shown in `authorized_keys` and `ssh-add -l`). */
export function makeManagedKey(comment: string): ManagedKey {
	const { privateKey } = generateKeyPairSync("ed25519");
	const jwk = privateKey.export({ format: "jwk" });
	// An ed25519 JWK always carries its seed `d` and public key `x`.
	const seed = Buffer.from(jwk.d!, "base64url");
	const pub = Buffer.from(jwk.x!, "base64url");
	const type = Buffer.from("ssh-ed25519");
	const publicBlob = Buffer.concat([sshString(type), sshString(pub)]);
	const secret = Buffer.concat([seed, pub]);
	const check = randomBytes(4);
	const unpadded = Buffer.concat([
		check,
		check,
		sshString(type),
		sshString(pub),
		sshString(secret),
		sshString(Buffer.from(comment)),
	]);
	// The private section is padded with 1, 2, 3, ... to the cipher's block size (8 for "none").
	const padding = Buffer.from(Array.from({ length: (8 - (unpadded.length % 8)) % 8 }, (_, i) => i + 1));
	const body = Buffer.concat([
		Buffer.from("openssh-key-v1\0"),
		sshString(Buffer.from("none")),
		sshString(Buffer.from("none")),
		sshString(Buffer.alloc(0)),
		uint32(1),
		sshString(publicBlob),
		sshString(Buffer.concat([unpadded, padding])),
	]);
	const lines = body.toString("base64").match(/.{1,70}/g) ?? [];
	const text = `-----BEGIN OPENSSH PRIVATE KEY-----\n${lines.join("\n")}\n-----END OPENSSH PRIVATE KEY-----\n`;
	const bytes = new Uint8Array(Buffer.from(text));
	for (const buffer of [seed, secret, unpadded, body]) buffer.fill(0);
	return { privateKey: bytes, publicKey: `ssh-ed25519 ${publicBlob.toString("base64")} ${comment}` };
}

/** An SSH wire string: its length, then its bytes. */
function sshString(bytes: Buffer): Buffer {
	return Buffer.concat([uint32(bytes.length), bytes]);
}

/** A big-endian 32-bit unsigned integer. */
function uint32(value: number): Buffer {
	const buffer = Buffer.alloc(4);
	buffer.writeUInt32BE(value);
	return buffer;
}
