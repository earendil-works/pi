// Check a release's files against its manifest: the manifest comes from a fake MCP tool that only scripts reach, the
// files lie in the working directory, which only `bash` reads (offered directly and to scripts). Does a script know
// that `tools.bash()` resolves to `{ output, exit_code, … }`, not a string? Compare `--presentation`.

import { createHash } from "node:crypto";
import type { Scenario } from "../scenario.ts";

const PLATFORMS = ["linux", "darwin", "windows", "freebsd"];
const ARCHES = ["x64", "arm64", "riscv64", "ia32"];

/** Sixteen artifacts; on disk, three differ from what the manifest's checksum was made from. */
const ARTIFACTS = PLATFORMS.flatMap((platform, p) =>
	ARCHES.map((arch, a) => {
		const name = `widget-2.3.0-${platform}-${arch}.tar.gz`;
		const published = `widget 2.3.0 build ${platform} ${arch} seed ${(p * 7919 + a * 104_729) % 99_991}\n`;
		const tampered = (p === 0 && a === 2) || (p === 2 && a === 1) || (p === 3 && a === 3);
		const onDisk = tampered ? published.replace("seed", "seed 0") : published;
		return { name, onDisk, sha256: createHash("sha256").update(published).digest("hex"), tampered };
	}),
);

export default {
	description: "check 16 files against a manifest: manifest from a script-only tool, files through bash offered directly",
	prompt:
		"./dist holds the artifacts of release v2.3.0 of acme/widget. Which of them do not match the release's published manifest? Answer with the file names.",
	servers: [
		{
			name: "releases",
			instructions: "Releases of the company's repositories and their manifests.",
			tools: [
				{
					name: "get_manifest",
					description:
						"The manifest of a release: each artifact's file name and its published SHA-256 checksum (hex), as `sha256sum` prints it.",
					inputSchema: {
						type: "object",
						properties: {
							repository: { type: "string", description: "owner/name" },
							tag: { type: "string", description: "The release's tag, such as v1.0.0." },
						},
						required: ["repository", "tag"],
					},
				},
			],
		},
	],
	tools: "codemode,bash,mcp__*",
	files: Object.fromEntries(ARTIFACTS.map((artifact) => [`dist/${artifact.name}`, artifact.onDisk])),
	handlers: {
		"releases/get_manifest": (args) => {
			if (args.repository !== "acme/widget" || args.tag !== "v2.3.0")
				throw new Error(`No release ${String(args.tag)} of ${String(args.repository)}.`);
			return {
				repository: "acme/widget",
				tag: "v2.3.0",
				artifacts: ARTIFACTS.map(({ name, sha256 }) => ({ file: name, sha256 })),
			};
		},
	},
	check: (answer) => {
		const missing = ARTIFACTS.filter((artifact) => artifact.tampered && !answer.includes(artifact.name));
		const extra = ARTIFACTS.filter((artifact) => !artifact.tampered && answer.includes(artifact.name));
		if (missing.length === 0 && extra.length === 0) return true;
		const names = (artifacts: typeof ARTIFACTS) => artifacts.map((artifact) => artifact.name).join(", ") || "none";
		return `missing ${names(missing)}; extra ${names(extra)}`;
	},
} satisfies Scenario;
