// Selectors of Share's rows and of a workspace's Settings face, for page and component tests: data only.

import type { PersonId } from "@earendil-works/pi-roam/v1";

/** A person's party. */
export const person = (id: PersonId) => ({ kind: "person", person: id }) as const;

/** The selector of party `key`'s row in the Share of `target`. */
export const rowOf = (target: string, key: string) =>
	`[data-things-share="${target}"] [data-things-share-row="${key}"]`;

/** The selector of party `key`'s sheet (`PartySheet`: a small modal on a desktop, a bottom sheet on a phone). */
export const sheetOf = (key: string) => `[data-things-party-sheet="${key}"]`;

/** A workspace's Settings face, drawn. */
export const FACE = "[data-things-workspace-settings]";
