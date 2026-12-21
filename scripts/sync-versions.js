#!/usr/bin/env node

/**
 * Validates lockstep versions for published packages, then synchronizes
 * exact internal dependency versions in all workspace packages, including private ones,
 * and in the apps next to the packages directory (`apps/*`), and gives the apps published in lockstep (Pi Roam) the
 * packages' version; the other apps are never published.
 * Only dependencies on published packages are rewritten: private packages, such as the
 * fixtures in Chord's examples, are referenced by path or git URL and must stay that way.
 */

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { findPackageDirectories } from "./package-workspaces.mjs";
import { getPublicWorkspacePackages } from "./release-packages.mjs";

const GENERATED_PACKAGE_SUFFIXES = [join("coding-agent", "install-lock")];

// Apps published at the packages' lockstep version.
const LOCKSTEP_APPS = new Set(["@earendil-works/pi-roam"]);

function readManifests(directories) {
	return directories.map((directory) => {
		const path = join(directory, "package.json");
		return { data: JSON.parse(readFileSync(path, "utf8")), path };
	});
}

const packageRoot = process.argv[2] ?? "packages";
const workspacePackages = readManifests(
	findPackageDirectories(packageRoot).filter(
		(directory) => !GENERATED_PACKAGE_SUFFIXES.some((suffix) => directory.endsWith(suffix)),
	),
);
// Apps pin the workspace packages exactly too; stale pins would make npm install them from the registry.
const appRoot = join(dirname(packageRoot), "apps");
const appPackages = existsSync(appRoot) ? readManifests(findPackageDirectories(appRoot)) : [];
// Not a filter over workspacePackages: that walk also finds leftover build output, such as
// packages/coding-agent/binaries/<platform>, which holds non-private copies of a package's manifest.
const publishedPackages = readManifests(getPublicWorkspacePackages(packageRoot).map(({ directory }) => directory));
const versionMap = new Map(publishedPackages.map((pkg) => [pkg.data.name, pkg.data.version]));

console.log("Current versions:");
for (const pkg of [...publishedPackages].sort((a, b) => a.data.name.localeCompare(b.data.name))) {
	console.log(`  ${pkg.data.name}: ${pkg.data.version}`);
}

const versions = new Set(publishedPackages.map((pkg) => pkg.data.version));
if (versions.size > 1) {
	console.error("\nERROR: Not all non-private packages have the same version.");
	console.error("Expected lockstep versioning. Run one of:");
	console.error("  npm run version:patch");
	console.error("  npm run version:minor");
	console.error("  npm run version:major");
	process.exit(1);
}

console.log("\nAll non-private packages are at the same version (lockstep).");

let totalUpdates = 0;
const updatedPackages = new Set();
for (const pkg of [...workspacePackages, ...appPackages]) {
	for (const dependencyType of ["dependencies", "devDependencies", "optionalDependencies"]) {
		const dependencies = pkg.data[dependencyType];
		if (!dependencies) {
			continue;
		}

		for (const [dependencyName, currentSpecifier] of Object.entries(dependencies)) {
			// Registry aliases such as `npm:@earendil-works/pi-ai@0.1.2` are never workspace-linked,
			// so lockstep bumping them would point at a version that is not published yet.
			const newSpecifier = versionMap.get(dependencyName);
			if (!newSpecifier || currentSpecifier === newSpecifier) {
				continue;
			}

			console.log(`\n${pkg.data.name}:`);
			console.log(
				`  ${dependencyName}: ${currentSpecifier} → ${newSpecifier}${dependencyType === "dependencies" ? "" : ` (${dependencyType})`}`,
			);
			dependencies[dependencyName] = newSpecifier;
			updatedPackages.add(pkg);
			totalUpdates++;
		}
	}
}

// Pi Roam (apps/roam) is published with each release at the packages' version, by its own job (build-binaries.yml's
// publish-pi-roam), so its version follows theirs; the other apps keep their own.
const [lockstepVersion] = versions;
for (const pkg of appPackages) {
	if (!LOCKSTEP_APPS.has(pkg.data.name) || lockstepVersion === undefined || pkg.data.version === lockstepVersion) {
		continue;
	}
	console.log(`\n${pkg.data.name}: version ${pkg.data.version} → ${lockstepVersion}`);
	pkg.data.version = lockstepVersion;
	updatedPackages.add(pkg);
}

for (const pkg of updatedPackages) {
	writeFileSync(pkg.path, `${JSON.stringify(pkg.data, null, "\t")}\n`);
}

if (totalUpdates === 0) {
	console.log("\nAll inter-package dependencies are already in sync.");
} else {
	console.log(`\nUpdated ${totalUpdates} dependency version(s).`);
}

// pi-ai reports its version in the User-Agent without reading package.json, which browsers cannot do.
const aiPackage = workspacePackages.find((pkg) => pkg.data.name === "@earendil-works/pi-ai");
const aiVersionPath = aiPackage && join(dirname(aiPackage.path), "src", "utils", "version.ts");
if (aiVersionPath && existsSync(aiVersionPath)) {
	const content = `// The @earendil-works/pi-ai package version. scripts/sync-versions.js keeps it in sync with package.json.\nexport const PI_AI_VERSION = ${JSON.stringify(aiPackage.data.version)};\n`;
	if (readFileSync(aiVersionPath, "utf8") !== content) {
		writeFileSync(aiVersionPath, content);
		console.log(`\nUpdated ${aiVersionPath} to ${aiPackage.data.version}.`);
	}
}
