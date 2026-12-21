// Radius's model lists as the gateway gave them, one per sign-in (`ModelsLists`, the table `models-lists`), keyed by
// the sign-in's id (`signIn`, from `RadiusAccountSignIn.access`), each in the providers plugin's shape of a login's
// catalog (`AccountCatalog`: the models, when they were checked, the gateway's origin they came from). Owned and
// written only by `RadiusModelsOffered` (`radius-models.ts`), through pi-ai's `ModelsStore` over one sign-in's row
// (`SignInList`), which copies pi-ai's entry field by field, stamps it with Pi Roam's own clock as it saves it
// (`checkedAt`, 0 only for a version 1 cell that had none: never checked), and saves only the models Pi Roam can use,
// each id once (`usableModels`, the providers plugin's check of a catalog): the rest are left out, as pi.dev's catalogs
// leave them out, and a list none of whose models is usable is refused, nothing saved (an empty list is saved: the
// organization has no models). What is shown is the saved list, never pi-ai's copy of the gateway's answer. Only the
// current sign-in's row is ever shown; rows of other sign-ins are deleted when the sign-in changes and as the object
// opens (`keepOnly`, `dropAll`).
//
// Not a column of the credential's row (`credential.ts`): the Radius thing, the Pi's credential and Radius's models are
// three objects, and the credential's row stays the secret and its refresh lease, written by the credential alone. (The
// providers plugin keeps a login's own list in a table of its own too, `account-catalogs`, for its own reason: a
// request's auth reads the login's row, which must not carry hundreds of models.)

import {
	arr,
	type Context,
	evolveTable,
	json,
	ne,
	num,
	obj,
	opt,
	type PiRoamPrincipal,
	type Static,
	type StoreSelf,
	str,
	unknown,
} from "@earendil-works/pi-roam/v1";
import type { AnyModel, ModelsStore, ModelsStoreEntry } from "@earendil-works/pi-roam/v1/server";
import { AccountCatalog, usableModels } from "@earendil-works/pi-roam/v1/server/providers";
import { radiusPlugin } from "./plugin.ts";

/** Version 1's cell: pi-ai's `ModelsStoreEntry` as it was. */
const StoredEntryV1 = obj({
	models: arr(unknown()),
	lastModified: opt(num()),
	checkedAt: opt(num()),
	etag: opt(str()),
	source: opt(str()),
});

/** One sign-in's list, version 1: its id and pi-ai's entry. Kept for the stores it wrote. */
export const ListsV1 = radiusPlugin.table("models-lists", {
	version: 1,
	columns: { signIn: str(), entry: json(StoredEntryV1, { version: 1 }) },
	key: ["signIn"],
});

/**
 * One sign-in's list, version 2: the entry is an `AccountCatalog`. A version 1 cell keeps its models, check time (none:
 * 0, due at once) and origin; pi.dev's `lastModified` and `etag` go (the gateway's list has neither).
 */
const Lists = evolveTable(ListsV1, (t) =>
	t.json(
		"entry",
		json(AccountCatalog, {
			version: 2,
			migrate: (old) => {
				// A version 1 cell passed its schema when it was written.
				const v1 = old as Static<typeof StoredEntryV1>;
				return { models: v1.models, checkedAt: v1.checkedAt ?? 0, source: v1.source };
			},
		}),
	),
);

/** The lists' reads and writes, each one transaction (see the file's head). */
export type ModelsLists = {
	/** Sign-in `signIn`'s list (`undefined`: none yet). */
	read(signIn: string, context: Context): Promise<AccountCatalog | undefined>;
	/** Writes sign-in `signIn`'s list. */
	write(signIn: string, catalog: AccountCatalog, context: Context): Promise<void>;
	/** Deletes sign-in `signIn`'s list. */
	drop(signIn: string, context: Context): Promise<void>;
	/** Deletes every list but sign-in `signIn`'s. */
	keepOnly(signIn: string, context: Context): Promise<void>;
	/** Deletes every list. */
	dropAll(context: Context): Promise<void>;
};

/** The lists of `self`'s object (in its factory: it owns the table). */
export function modelsLists(self: StoreSelf<PiRoamPrincipal>): ModelsLists {
	const lists = self.table(Lists);
	return {
		read: (signIn, context) => self.tx(async (tx) => (await tx.get(lists, { signIn }))?.entry, context),
		write: (signIn, catalog, context) =>
			self.tx(async (tx) => {
				tx.put(lists, { signIn, entry: catalog });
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
 * the one row; `catalog` is the list as last read or saved.
 */
export class SignInList implements ModelsStore {
	readonly #lists: ModelsLists;
	readonly #signIn: string;
	readonly #context: Context;
	#catalog: AccountCatalog | undefined;

	constructor(lists: ModelsLists, signIn: string, context: Context) {
		this.#lists = lists;
		this.#signIn = signIn;
		this.#context = context;
	}

	/** The list as last read or saved (`undefined`: none). */
	get catalog(): AccountCatalog | undefined {
		return this.#catalog;
	}

	async read(): Promise<ModelsStoreEntry | undefined> {
		this.#catalog = await this.#lists.read(this.#signIn, this.#context);
		if (this.#catalog === undefined) return undefined;
		const { models, checkedAt, source } = this.#catalog;
		// Checked as pi-ai's models when they were saved (`write`). A check time of 0 is none.
		return { models: models as AnyModel[], checkedAt: checkedAt === 0 ? undefined : checkedAt, source };
	}

	/** Saves the usable models of `entry` (see the file's head); refuses a list none of whose models is usable. */
	async write(_providerId: string, entry: ModelsStoreEntry): Promise<void> {
		// Wire input: what the gateway answered, as pi-ai parsed it.
		const models = usableModels(entry.models, "the gateway's list");
		if (entry.models.length > 0 && models.length === 0) {
			throw new Error("radius: the gateway's list holds no usable model");
		}
		// By name: the check time is Pi Roam's clock at the save, not pi-ai's; pi-ai's `lastModified` and `etag` are pi.dev's
		// validators, which the gateway's list has none of.
		const catalog: AccountCatalog = { models, checkedAt: Date.now(), source: entry.source };
		await this.#lists.write(this.#signIn, catalog, this.#context);
		this.#catalog = catalog;
	}

	async delete(): Promise<void> {
		await this.#lists.drop(this.#signIn, this.#context);
		this.#catalog = undefined;
	}
}
