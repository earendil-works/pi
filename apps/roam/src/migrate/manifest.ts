// What `pi-roam migrate` knows of a build's stored definitions (ERNDL-1192): a manifest per build, frozen in this
// folder, the pre-reset build's (`prereset.ts`, what a store to convert must hold) and the reset release's (`reset.ts`,
// what the converter writes). Each definition says where it comes from: Pi Roam's own were reset to version 1;
// Durable's and Chord's own keep their versions and are never touched.

/** Who declared a definition: Pi Roam (its base or a built-in plugin), or Durable or Chord themselves. */
export type Origin = "pi-roam" | "durable" | "chord";

/** A column as Chord's catalog records it (`chord_tables.definition`'s `columns`). */
export type ColumnRecord = {
	readonly type: string;
	readonly optional?: true;
	readonly default?: string | number | boolean;
	/** A `json(...)` column's version and schema fingerprint. */
	readonly version?: number;
	readonly fingerprint?: string;
	readonly host?: string;
};

/** A table at its newest version: what Chord's catalog records of it, and the fingerprints of its older versions. */
export type TableEntry = {
	readonly origin: Origin;
	readonly version: number;
	readonly fingerprint: string;
	readonly columns: { readonly [name: string]: ColumnRecord };
	readonly key: readonly string[];
	readonly indexes: { readonly [name: string]: readonly string[] };
	/** Each older version's fingerprint, by version: a store recording one is behind its build. */
	readonly older: { readonly [version: string]: string };
};

/** A Chord document (a thing value, a text store's log or snapshot, a job's state among them) at its newest version. */
export type DocumentEntry = {
	readonly origin: Origin;
	readonly version: number;
	readonly fingerprint: string;
	readonly keyed: boolean;
};

/** A persisted job: its version and fingerprint (in its run records' values) and its state document's name. */
export type JobEntry = { readonly version: number; readonly fingerprint: string; readonly state?: string };

/** A summary's form: its version and its schema's fingerprint. */
export type SummaryForm = { readonly version: number; readonly fingerprint: string };

/** Every stored definition of one build, by name. */
export type Manifest = {
	readonly tables: { readonly [name: string]: TableEntry };
	readonly documents: { readonly [name: string]: DocumentEntry };
	readonly jobs: { readonly [name: string]: JobEntry };
	readonly durableDocuments: {
		readonly [name: string]: { readonly origin: Origin; readonly version: number; readonly history: string };
	};
	readonly durableTasks: { readonly [name: string]: { readonly origin: Origin; readonly version: number } };
	readonly requests: { readonly [name: string]: { readonly version: number; readonly fingerprint: string } };
	readonly preferences: { readonly [name: string]: { readonly version: number } };
	readonly kinds: { readonly [name: string]: { readonly version: number; readonly summary?: SummaryForm } };
	readonly workspaceKinds: { readonly [name: string]: { readonly summary?: SummaryForm } };
};
