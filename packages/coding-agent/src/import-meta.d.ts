// `import.meta.build` is stamped by the xbintsc compiler into the executables it
// builds; under Node, Bun and the esbuild-bundled Node distribution it is absent.
// A .d.ts keeps the declaration out of the source graph, because xbintsc erases
// types and does not parse `declare global`.
interface ImportMeta {
	readonly build?: {
		readonly compiler: "xbintsc";
		readonly version: string;
		readonly target: string;
	};
}
