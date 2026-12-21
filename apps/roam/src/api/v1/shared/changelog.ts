// What's new in a plugin since a version: the entries of its CHANGELOG above that version's `## [x.y.z]` heading
// (the heading rule `pi-roam plugin check` holds a plugin's CHANGELOG to). Page-safe: no semver, plain text.

/**
 * The part of `changelog` above its `## [<version>]` heading, from the first `## ` heading on: the entries newer than
 * `version`, trimmed (empty when that heading is the first entry); null when it has no such heading.
 */
export function changelogSince(changelog: string, version: string): string | null {
	const lines = changelog.split(/\r?\n/);
	const at = lines.findIndex((line) => headingVersion(line) === version);
	if (at === -1) return null;
	const first = lines.findIndex((line) => line.startsWith("## "));
	return lines.slice(first, at).join("\n").trim();
}

/** The version a `## [x.y.z]` heading names (with or without a date after it), else undefined. */
function headingVersion(line: string): string | undefined {
	return /^## \[([^\]]+)\]/.exec(line)?.[1];
}
