// The running Node's own `node:assert` for the page's bundle: its modules' source as Node holds them, so the page's
// assertions are those of the Node that runs the tests, whatever its version. `page-assert.ts` has what they need of it.

/** Node's modules that run in the page as they are. */
const MODULES = [
	"internal/per_context/primordials",
	"internal/util/types",
	"internal/util/comparisons",
	"internal/assert",
	"internal/assert/utils",
	"assert",
] as const;

/** Each module's source by its name; throws where this Node doesn't give it: no other assert would be its own. */
export function nodeAssertSources(
	natives: Readonly<Record<string, unknown>> | undefined = nativesOf(),
): ReadonlyMap<string, string> {
	return new Map(
		MODULES.map((name) => {
			const source = natives?.[name];
			if (typeof source !== "string")
				throw new Error(
					`component tests run Node's own assert in the page, and Node ${process.version} doesn't give the source of its ${name} (process.binding("natives")): run them with a Node that does (26)`,
				);
			return [name, source];
		}),
	);
}

function nativesOf(): Readonly<Record<string, unknown>> | undefined {
	try {
		return (process as unknown as { binding(name: string): Record<string, unknown> }).binding("natives");
	} catch {
		return undefined;
	}
}

/** The page's module of it: `page-assert.ts` (at `pageAssert`) given each of `sources` as a function of what Node gives it. */
export function nodeAssertModule(sources: ReadonlyMap<string, string>, pageAssert: string): string {
	const functions = [...sources].map(
		([name, source]) =>
			`${JSON.stringify(name)}: function (exports, require, module, process, internalBinding, primordials) {${source}\n}`,
	);
	return `import { assertOf } from ${JSON.stringify(pageAssert)};\nexport default assertOf({${functions.join(",\n")}});`;
}
