// When the built-in model data was generated, read from its manifest alone: a host that loads providers one at a time
// (or none) can compare a remote catalog with the shipped data without importing `providers/all`, which loads every
// provider and all of their models.

import modelDataManifest from "./data/.manifest.json" with { type: "json" };

/** Generation timestamp shared by all built-in provider catalogs. */
export function getBuiltinModelDataGeneratedAt(): number | undefined {
	const generatedAt = Date.parse(modelDataManifest.generatedAt);
	return Number.isNaN(generatedAt) ? undefined : generatedAt;
}
