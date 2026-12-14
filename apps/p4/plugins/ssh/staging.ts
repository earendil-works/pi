// Secrets a person staged for an SSH host, on the server: a password, a pasted private key with its passphrase, or
// Pi's key made for a new host, each under a one-time handle the page hands to a make, a sign-in change or a test,
// never the secret itself (target §15: a secret comes as a one-time handle), a few per person at a time, one per use
// of each of their drafts (staging again replaces it; Pi's key is handed out again while it waits). Only the person
// who staged a secret may use its handle; a make or a sign-in change takes it (into the vault), a test only reads it;
// one left alone is dropped after a while, and every one when the server's object ends. A pasted key is checked as it is staged: it must open
// (with its passphrase) in a throwaway agent, which also tells its public key.

import { randomBytes } from "node:crypto";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { invalid, type PersonId } from "@earendil-works/p4/v1";
import { Agent } from "./agent.ts";
import type { AskpassBroker } from "./askpass.ts";
import type { SshHostId } from "./contract.ts";
import { messages } from "./messages.ts";
import type { DraftOf } from "./own.ts";

/** A staged secret: a password, or a private key (Pi's own or pasted) with its public key and passphrase. */
export type Staged =
	| { readonly kind: "password"; readonly password: Buffer }
	| {
			readonly kind: "key";
			readonly managed: boolean;
			readonly privateKey: Buffer;
			readonly passphrase: Buffer | undefined;
			readonly publicKey: string;
	  };

/**
 * What a staged secret is for: its draft (the make's or a host's Settings) and its use there (the sign-in's password,
 * the password installing Pi's key, a pasted key, Pi's key). A draft keeps one secret per use: staging again replaces
 * it, so a form opened and closed again never piles up secrets. `carried`: a restore's carried sign-in, of no draft,
 * so it never replaces a secret staged through a page (nor one another): its make takes it or its caller drops it.
 */
export type StagedFor =
	| { readonly draft: DraftOf; readonly use: "signIn" | "install" | "pasted" | "managed" }
	| { readonly carried: true };

/** How many staged secrets one person may have waiting. */
const MAX_STAGED = 5;

/** How long a staged secret waits for its make, change or test. */
const KEPT_MS = 15 * 60_000;

/** A staged secret, whose it is and what for, and the timer that drops it. */
type Entry = {
	readonly person: PersonId;
	readonly use: StagedFor;
	readonly staged: Staged;
	readonly timer: ReturnType<typeof setTimeout>;
};

/** The staged secrets of one life of the server's object: see the file's head. */
export class Staging {
	readonly #entries = new Map<string, Entry>();
	// Each person's waiting handles: what `room` counts and `waiting` looks through, never every person's.
	readonly #byPerson = new Map<PersonId, Set<string>>();

	/**
	 * Refuses `person` another staged secret while they have `MAX_STAGED` waiting (a pasted key's check starts an
	 * agent: a page can't start them without end); `use`'s own waiting secret doesn't count, as staging replaces it.
	 */
	room(person: PersonId, use: StagedFor): void {
		const handles = this.#byPerson.get(person);
		const waiting = (handles?.size ?? 0) - (this.waiting(person, use) === undefined ? 0 : 1);
		if (waiting < MAX_STAGED) return;
		throw invalid("args", "ssh: too many staged secrets", { message: messages.message("tooManyStaged") });
	}

	/** `person`'s secret waiting for `use`, with its handle; `undefined` when none waits. */
	waiting(person: PersonId, use: StagedFor): { readonly handle: string; readonly staged: Staged } | undefined {
		for (const handle of this.#byPerson.get(person) ?? NONE) {
			const entry = this.#entries.get(handle)!;
			if (sameUse(entry.use, use)) return { handle, staged: entry.staged };
		}
		return undefined;
	}

	/** Stages `staged` for `person`'s `use` (see `room`), dropping the secret waiting for it before; its handle. */
	put(person: PersonId, use: StagedFor, staged: Staged): string {
		this.room(person, use);
		const before = this.waiting(person, use);
		if (before !== undefined) this.#drop(before.handle);
		const handle = randomBytes(16).toString("hex");
		const timer = setTimeout(() => this.#drop(handle), KEPT_MS);
		timer.unref();
		this.#entries.set(handle, { person, use, staged, timer });
		let handles = this.#byPerson.get(person);
		if (handles === undefined) {
			handles = new Set();
			this.#byPerson.set(person, handles);
		}
		handles.add(handle);
		return handle;
	}

	/** `person`'s secret under `handle`, kept; refused when it is gone or another's. */
	peek(person: PersonId, handle: string): Staged {
		const entry = this.#entries.get(handle);
		if (entry === undefined || entry.person !== person) throw stale();
		return entry.staged;
	}

	/** `person`'s secret under `handle`, taken (the caller clears it); refused when it is gone or another's. */
	take(person: PersonId, handle: string): Staged {
		const staged = this.peek(person, handle);
		this.#forget(handle);
		return staged;
	}

	/** Drops `person`'s secret under `handle`, cleared: whether it was still there (no make or change took it). */
	drop(person: PersonId, handle: string): boolean {
		if (this.#entries.get(handle)?.person !== person) return false;
		this.#drop(handle);
		return true;
	}

	/** Drops every staged secret, cleared. */
	close(): void {
		for (const handle of [...this.#entries.keys()]) this.#drop(handle);
	}

	#drop(handle: string): void {
		const entry = this.#entries.get(handle);
		if (entry === undefined) return;
		this.#forget(handle);
		clearStaged(entry.staged);
	}

	/** Takes `handle`'s entry off the lists (its secret not cleared: a `take` hands it on). */
	#forget(handle: string): void {
		const entry = this.#entries.get(handle)!;
		clearTimeout(entry.timer);
		this.#entries.delete(handle);
		const handles = this.#byPerson.get(entry.person)!;
		handles.delete(handle);
		if (handles.size === 0) this.#byPerson.delete(entry.person);
	}
}

const NONE: ReadonlySet<string> = new Set();

/** Whether `a` and `b` are the same draft's same use (a carried secret is no other's). */
function sameUse(a: StagedFor, b: StagedFor): boolean {
	if ("carried" in a || "carried" in b) return false;
	return a.use === b.use && a.draft.workspace === b.draft.workspace && a.draft.machine === b.draft.machine;
}

/** Clears a staged secret's bytes. */
export function clearStaged(staged: Staged): void {
	if (staged.kind === "password") staged.password.fill(0);
	else {
		staged.privateKey.fill(0);
		staged.passphrase?.fill(0);
	}
}

/** The refusal of a handle that is gone (used, dropped, or another person's). */
function stale(): Error {
	return invalid("args", "ssh: no such staged secret", { message: messages.message("staleHandle") });
}

/** The machine of a key checked outside any host: a throwaway agent's key belongs to none. */
const NO_HOST = "" as SshHostId;

/**
 * Checks pasted `privateKey` (with `passphrase`): it opens in a throwaway agent in `dir`, passphrase through `broker`;
 * answers its public key, refuses (with `badKey`) a key that doesn't open.
 */
export async function checkKey(
	privateKey: Buffer,
	passphrase: Buffer | undefined,
	broker: AskpassBroker,
	dir: string,
): Promise<string> {
	const home = join(dir, `k-${randomBytes(4).toString("hex")}`);
	const agent = new Agent({ dir: home, pidFile: join(home, "agent.pid"), socket: join(home, "agent.sock") });
	const grant = passphrase === undefined ? undefined : broker.grant(passphrase);
	try {
		await agent.load(NO_HOST, "", privateKey, grant?.env).catch(() => {
			throw invalid("args", "ssh: a pasted key that doesn't open", { message: messages.message("badKey") });
		});
		const [publicKey] = await agent.publicKeys();
		if (publicKey === undefined) throw invalid("args", "ssh: a pasted key with no public key");
		return publicKey;
	} finally {
		grant?.revoke();
		await agent.close();
		await rm(home, { recursive: true, force: true });
	}
}
