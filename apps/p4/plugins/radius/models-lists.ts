// Radius's model lists as the gateway gave them, one per sign-in (`ModelsLists`, the table `models-lists`): what pi-ai's
// Radius provider persists of its catalog (pi-ai's `ModelsStoreEntry`: the models, when they were checked, the
// gateway's origin they came from), keyed by the sign-in's id (`signIn`, from `RadiusAccountSignIn.access`). Owned and
// written only by `RadiusModelsOffered` (`radius-models.ts`), through pi-ai's `ModelsStore` over one sign-in's row
// (`SignInList`), which saves a list only when every model of it is one p4 can use, each id once (`usableModels`, the
// providers plugin's check of a catalog): a list with any other model is refused, nothing saved. Only the current
// sign-in's row is ever shown; rows of other sign-ins are deleted when the sign-in changes and as the object opens
// (`keepOnly`, `dropAll`).
//
// Not a column of the credential's row (`credential.ts`): in the providers plugin a login's row is the login, so its
// list lives there; here the Radius thing, the Pi's credential and Radius's models are three objects, and the
// credential's row stays the secret and its refresh lease, written by the credential alone.

import {
	arr,
	type Context,
	json,
	ne,
	num,
	obj,
	opt,
	type P4Principal,
	type StoreSelf,
	str,
	unknown,
} from "@earendil-works/p4/v1";
import type { AnyModel, ModelsStore, ModelsStoreEntry } from "@earendil-works/p4/v1/server";
import { usableModels } from "@earendil-works/p4/v1/server/providers";
import { radiusPlugin } from "./plugin.ts";

/** pi-ai's `ModelsStoreEntry` as stored: its models are pi-ai's, checked as they were saved (`SignInList.write`). */
const StoredEntry = obj({
	models: arr(unknown()),
	lastModified: opt(num()),
	checkedAt: opt(num()),
	etag: opt(str()),
	source: opt(str()),
});

/** One sign-in's list: its id and pi-ai's entry. */
const Lists = radiusPlugin.table("models-lists", {
	version: 1,
	columns: { signIn: str(), entry: json(StoredEntry, { version: 1 }) },
	key: ["signIn"],
});

/** The lists' reads and writes, each one transaction (see the file's head). */
export type ModelsLists = {
	/** Sign-in `signIn`'s list (`undefined`: none yet). */
	read(signIn: string, context: Context): Promise<ModelsStoreEntry | undefined>;
	/** Writes sign-in `signIn`'s list. */
	write(signIn: string, entry: ModelsStoreEntry, context: Context): Promise<void>;
	/** Deletes sign-in `signIn`'s list. */
	drop(signIn: string, context: Context): Promise<void>;
	/** Deletes every list but sign-in `signIn`'s. */
	keepOnly(signIn: string, context: Context): Promise<void>;
	/** Deletes every list. */
	dropAll(context: Context): Promise<void>;
};

/** The lists of `self`'s object (in its factory: it owns the table). */
export function modelsLists(self: StoreSelf<P4Principal>): ModelsLists {
	const lists = self.table(Lists);
	return {
		read: (signIn, context) =>
			self.tx(async (tx) => {
				const row = await tx.get(lists, { signIn });
				// The models are pi-ai's, as it wrote them (`write`).
				return row === undefined ? undefined : { ...row.entry, models: row.entry.models as AnyModel[] };
			}, context),
		write: (signIn, entry, context) =>
			self.tx(async (tx) => {
				// pi-ai's entry as it is (read only, as every value handed to Chord): its schema's array is a mutable type.
				tx.put(lists, { signIn, entry: { ...entry, models: entry.models as unknown[] } });
			}, context),
		drop: (signIn, context) =>
			self.tx(async (tx) => {
				tx.delete(lists, { signIn });
			}, context),
		// A handful of rows at most (one per sign-in a stop left behind): no index.
		keepOnly: (signIn, context) =>
			self.tx(async (tx) => {
				tx.deleteWhere(lists, (row) => ne(row.signIn, signIn));
			}, context),
		dropAll: (context) =>
			self.tx(async (tx) => {
				// Every row: no sign-in's id is empty.
				tx.deleteWhere(lists, (row) => ne(row.signIn, ""));
			}, context),
	};
}

/**
 * pi-ai's `ModelsStore` over sign-in `signIn`'s list, for one refresh in `context`: whatever the refresh's provider id,
 * the one row; `entry` is the list as last read or written.
 */
export class SignInList implements ModelsStore {
	readonly #lists: ModelsLists;
	readonly #signIn: string;
	readonly #context: Context;
	#entry: ModelsStoreEntry | undefined;

	constructor(lists: ModelsLists, signIn: string, context: Context) {
		this.#lists = lists;
		this.#signIn = signIn;
		this.#context = context;
	}

	/** The list as last read or written (`undefined`: none). */
	get entry(): ModelsStoreEntry | undefined {
		return this.#entry;
	}

	async read(): Promise<ModelsStoreEntry | undefined> {
		this.#entry = await this.#lists.read(this.#signIn, this.#context);
		return this.#entry;
	}

	async write(_providerId: string, entry: ModelsStoreEntry): Promise<void> {
		// Wire input: what the gateway answered, as pi-ai parsed it.
		if (usableModels(entry.models, "the gateway's list").length !== entry.models.length) {
			throw new Error("radius: the gateway's list has models p4 can't use (malformed or repeated)");
		}
		await this.#lists.write(this.#signIn, entry, this.#context);
		this.#entry = entry;
	}

	async delete(): Promise<void> {
		await this.#lists.drop(this.#signIn, this.#context);
		this.#entry = undefined;
	}
}
