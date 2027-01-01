// Versions in the base (semver lives here: facets can't import it): whether a package's Pi Roam peer range admits this
// Pi Roam, what `npm view` offers for a source (a trust boundary), and the one update a source's offers make.

import type { Artifact, UpdateCheck } from "@earendil-works/pi-roam/v1";
import semver from "semver";
import type { NpmWant } from "./source.ts";

/** Pi Roam's package name, as a plugin's `package.json` declares its peer. */
export const PI_ROAM_PACKAGE = "@earendil-works/pi-roam";

/** An npm package's artifact: what an npm source runs. */
export type NpmArtifact = Extract<Artifact, { kind: "npm" }>;

/** One version `npm view` answered for a source: its name, version and declared peers (unchecked). */
export type NpmOffer = { readonly name: string; readonly version: string; readonly peerDependencies: unknown };

/** Whether `range` (a `package.json` peer range) admits `version` (the running Pi Roam's), prereleases included. */
export function peerRangeFits(range: string, version: string): boolean {
	return semver.satisfies(version, range, { includePrerelease: true });
}

/** The lowest version `range` admits where it is older than `version`; undefined where it admits none. */
export function olderAdmitted(range: string, version: string): string | undefined {
	const lowest = semver.minVersion(range);
	return lowest !== null && semver.lt(lowest, version) ? lowest.version : undefined;
}

/** Whether `request` (a dependency's in a `package.json`) is one exact version, no range. */
export function exactVersion(request: string): boolean {
	return semver.valid(request) !== null;
}

/**
 * Whether a plugin's manifest version `version` is `atLeast` or newer. A manifest's version is any text: one like `1.2`
 * is read as `1.2.0`, one that names no version is never new enough.
 */
export function versionAtLeast(version: string, atLeast: string): boolean {
	const read = semver.parse(version) ?? semver.coerce(version);
	return read !== null && semver.gte(read, atLeast);
}

/**
 * The `@earendil-works/pi-roam` peer range `pkg` (a parsed `package.json`: a trust boundary) declares: undefined when
 * it declares none, or why it can't be read (no object, a range that isn't text or semver can't read).
 */
export function piRoamPeerRange(
	pkg: unknown,
): string | undefined | { readonly kind: "unreadable"; readonly why: string } {
	if (typeof pkg !== "object" || pkg === null) return { kind: "unreadable", why: "package.json is no object" };
	const peers = "peerDependencies" in pkg ? pkg.peerDependencies : undefined;
	if (peers === undefined) return undefined;
	if (typeof peers !== "object" || peers === null) return { kind: "unreadable", why: "peerDependencies is no object" };
	const range = PI_ROAM_PACKAGE in peers ? peers[PI_ROAM_PACKAGE] : undefined;
	if (range === undefined) return undefined;
	if (typeof range !== "string" || semver.validRange(range) === null) {
		return { kind: "unreadable", why: `the ${PI_ROAM_PACKAGE} peer range ${JSON.stringify(range)} can't be read` };
	}
	return range;
}

/** What `npm view` answered for a source: its offers, or why they can't be read. */
export type NpmOffers =
	| { readonly kind: "offers"; readonly offers: readonly NpmOffer[] }
	| { readonly kind: "failed"; readonly why: string };

/**
 * The offers in `output` (what `npm view <name>@<want> name version peerDependencies --json` printed, parsed: one
 * object, or a list of them when several versions match; a trust boundary), each an object with source `name`'s name
 * and a valid version; why not when there are none or one is malformed.
 */
export function npmOffers(output: unknown, name: string): NpmOffers {
	const all = Array.isArray(output) ? output : [output];
	const offers: NpmOffer[] = [];
	for (const each of all) {
		if (typeof each !== "object" || each === null || !("name" in each) || !("version" in each)) {
			return { kind: "failed", why: `npm answered no version of ${name}` };
		}
		const { version } = each;
		if (each.name !== name || typeof version !== "string" || semver.valid(version) === null) {
			return { kind: "failed", why: `npm answered something other than a version of ${name}` };
		}
		offers.push({ name, version, peerDependencies: "peerDependencies" in each ? each.peerDependencies : undefined });
	}
	if (offers.length === 0) return { kind: "failed", why: `npm answered no version of ${name}` };
	return { kind: "offers", offers };
}

/**
 * The update `offers` make for an npm source running `running` that asks for `want`, judged against Pi Roam
 * `roamVersion`: the newest version newer than the running one (and within `want`'s range) whose Pi Roam peer range
 * admits `roamVersion` is available, with the newest newer one beside it that doesn't fit (`blocked`); only one that
 * doesn't fit is blocked; none is current. A pinned source has no update. A version declaring no Pi Roam peer fits (its
 * install warns).
 */
export function npmUpdate(
	offers: readonly NpmOffer[],
	running: NpmArtifact,
	want: NpmWant,
	roamVersion: string,
): UpdateCheck {
	if (want.kind === "version") return { kind: "current" };
	const newer = npmCandidates(offers, want).filter((offer) => semver.gt(offer.version, running.version));
	const [newest] = newer;
	if (newest === undefined) return { kind: "current" };
	const artifact = (offer: NpmOffer): NpmArtifact => ({ kind: "npm", name: running.name, version: offer.version });
	const newestNeeds = offerNeeds(newest, roamVersion);
	if (newestNeeds === undefined) return { kind: "available", to: artifact(newest), blocked: null };
	const fitting = newer.find((offer) => offerNeeds(offer, roamVersion) === undefined);
	if (fitting === undefined) return { kind: "blocked", to: artifact(newest), needs: newestNeeds };
	return { kind: "available", to: artifact(fitting), blocked: { to: artifact(newest), needs: newestNeeds } };
}

/** The offers `want` admits (a range's matches; every offer for a tag or a version), newest first. */
export function npmCandidates(offers: readonly NpmOffer[], want: NpmWant): readonly NpmOffer[] {
	return offers
		.filter((offer) => want.kind !== "range" || semver.satisfies(offer.version, want.range))
		.sort((a, b) => semver.rcompare(a.version, b.version));
}

/**
 * What `offer` needs of Pi Roam that `roamVersion` isn't: its peer range, or why it can't be read; undefined when it
 * fits.
 */
export function offerNeeds(offer: NpmOffer, roamVersion: string): string | undefined {
	const range = piRoamPeerRange({ peerDependencies: offer.peerDependencies });
	if (range === undefined) return undefined;
	if (typeof range !== "string") return range.why;
	return peerRangeFits(range, roamVersion) ? undefined : range;
}

/** The range `npm view` is asked with for `want`: npm answers `*`, `x` and an empty range with the default tag. */
export function npmViewWant(want: NpmWant): string {
	switch (want.kind) {
		case "version":
			return want.version;
		case "tag":
			return want.tag;
		case "range":
			return ["*", "x", "X", ""].includes(want.range.trim()) ? ">=0.0.0" : want.range;
	}
}
