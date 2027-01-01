// What the facets of the built-in plugins and the base's serve on each host (`ServedNow`, read by `contracts-now.ts`),
// and what of an older release's is gone (`servedBreaks`): a plugin written for it asks the host it runs on, by its own
// declaration, whether a contract file exports the name or a function of one reaches it. What neither does is the
// built-in plugin's own.

/** The hosts facets run on. */
export type FacetHostKind = "server" | "worker" | "web";

/**
 * What the facets of one host serve: each object's versions with their fingerprints, and each registry's versions with
 * who is served at it: plugins contributing `entries` and readers, or `readers` alone (one nobody contributes to).
 */
export type ServedOn = {
	readonly objects: Readonly<Record<string, Readonly<Record<number, string>>>>;
	readonly registries: Readonly<Record<string, Readonly<Record<number, "entries" | "readers">>>>;
};

/** What today's facets serve, by host. */
export type ServedNow = Readonly<Record<FacetHostKind, ServedOn>>;

/** What `then` served of the names `asked` for and `now` doesn't, a line each. */
export function servedBreaks(then: ServedNow, now: ServedNow, asked: ReadonlySet<string>): readonly string[] {
	return (Object.keys(then) as FacetHostKind[]).flatMap((host) => {
		const today = now[host];
		const wanted = <T>(served: Readonly<Record<string, T>>) =>
			Object.entries(served).filter(([name]) => asked.has(name));
		const objects = wanted(then[host].objects).flatMap(([name, versions]) =>
			Object.entries(versions).flatMap(([version, fingerprint]) =>
				today.objects[name]?.[Number(version)] === fingerprint
					? []
					: [`${name} v${version} (${fingerprint}) has no provider on the ${host} any more`],
			),
		);
		const registries = wanted(then[host].registries).flatMap(([name, versions]) =>
			Object.entries(versions).flatMap(([version, whom]) => {
				const served = today.registries[name]?.[Number(version)];
				if (served === undefined) return [`registry ${name} v${version} has no provider on the ${host} any more`];
				return served === "readers" && whom === "entries"
					? [`registry ${name} v${version} takes no entries on the ${host} any more: map them (\`contribution\`)`]
					: [];
			}),
		);
		return [...objects, ...registries];
	});
}
