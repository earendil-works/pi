// Builds the bench into `out/`: static files, to be served by anything. `node build.mjs [--dev]`, Node 26.
//
// It takes the app's transcript from the checkout it lies in, as it is, and exchanges four of its modules: the list
// (`list-switch.tsx`), the feed (`conversation-hold.ts`), who knows the paths (`path-reader.tsx`) and an answer's code (`code-switch.tsx`).

import { execFileSync } from "node:child_process";
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, dirname, join, resolve } from "node:path";
import { build } from "esbuild";

const HERE = import.meta.dirname;
const APP = resolve(HERE, "..");
/** Where the bench goes, whole: a page being served meanwhile never meets half a build. */
const DONE = resolve(process.env.OUT ?? join(HERE, "out"));
const OUT = `${DONE}.new`;
const dev = process.argv.includes("--dev");
const require = createRequire(join(APP, "package.json"));
const git = (...args) => execFileSync("git", args, { cwd: HERE, encoding: "utf8" }).trim();
const commit = `${git("rev-parse", "--short=10", "HEAD")}${git("status", "--porcelain", "--", ".") === "" ? "" : "+"}`;

/** The app's own last commit below the bench's: what its rows and 1.13's list are. */
const app = git("log", "-1", "--format=%h", "--", "../plugins", "../src");

const TRANSCRIPT = join(APP, "plugins/transcript");
/** The app's modules the bench has its own for, only where the app itself imports them. */
const OWN = new Map([
	[join(TRANSCRIPT, "list/plain-list.tsx"), join(HERE, "list-switch.tsx")],
	[join(TRANSCRIPT, "conversation-hold.ts"), join(HERE, "conversation-hold.ts")],
	[join(TRANSCRIPT, "answer-code.tsx"), join(HERE, "code-switch.tsx")],
	[join(TRANSCRIPT, "path-reader.tsx"), join(HERE, "path-reader.tsx")],
]);

const bench = {
	name: "bench",
	setup(builder) {
		builder.onResolve({ filter: /^\.\.?\// }, ({ path, resolveDir, importer }) => {
			const own = OWN.get(resolve(resolveDir, path));
			return own === undefined || importer.startsWith(HERE) ? undefined : { path: own };
		});
		builder.onResolve({ filter: /^bench:lists$/ }, () => ({ path: "lists", namespace: "bench" }));
		builder.onLoad({ filter: /.*/, namespace: "bench" }, () => {
			// A list is a file of `lists/` that says what it is about.
			const files = readdirSync(join(HERE, "lists")).filter(
				(name) => name.endsWith(".tsx") && readFileSync(join(HERE, "lists", name), "utf8").includes("export default {"),
			);
			return {
				contents: [
					...files.map((name, n) => `import list${n} from ${JSON.stringify(`./lists/${name}`)};`),
					`export default { ${files.map((name, n) => `${JSON.stringify(basename(name, ".tsx"))}: list${n}`).join(", ")} };`,
				].join("\n"),
				resolveDir: HERE,
				loader: "js",
				watchFiles: files.map((name) => join(HERE, "lists", name)),
			};
		});
		// Elanor's run line takes the wheel while the pointer rests on it: only with `?tickers=on` here.
		builder.onLoad({ filter: /elanor-react\/dist\/ticker\/gestures\.js$/ }, ({ path }) => {
			const source = readFileSync(path, "utf8");
			const line = "const onWheel = (event)=>{";
			if (!source.includes(line)) throw new Error("the ticker's wheel handler looks different: mend build.mjs");
			const quiet = `${line} if (!new URLSearchParams(location.search).has("tickers")) return;`;
			return { contents: source.replace(line, quiet), loader: "js" };
		});
	},
};

rmSync(OUT, { recursive: true, force: true });
mkdirSync(join(OUT, "fonts"), { recursive: true });
const { metafile } = await build({
	entryPoints: { bench: join(HERE, "main.tsx") },
	outdir: OUT,
	entryNames: "[name]-[hash]",
	chunkNames: "chunks/[name]-[hash]",
	assetNames: "assets/[name]-[hash]",
	bundle: true,
	splitting: true,
	format: "esm",
	platform: "browser",
	target: "es2022",
	jsx: "automatic",
	tsconfigRaw: "{}",
	conditions: ["source", "module"],
	minify: !dev,
	sourcemap: "linked",
	metafile: true,
	define: {
		"process.env.NODE_ENV": dev ? '"development"' : '"production"',
		"process.env": "{}",
		BENCH_COMMIT: JSON.stringify(commit),
		BENCH_APP: JSON.stringify(app),
	},
	loader: Object.fromEntries([".woff2", ".woff", ".ttf", ".png", ".svg", ".wasm", ".webp"].map((kind) => [kind, "file"])),
	plugins: [bench],
	logLevel: "warning",
});
/** The lists as their files say them: as released or as tried first, the controls last. */
const ORDER = ["1.12", "1.13", "smooth", "glide", "return", "settle", "flat", "rest", "crest", "reef", "swell", "level"];
const CONTROLS = ["stays", "all", "page", "bare"];
/** Made for an answer cut into its blocks: the start page's links say so in the address. */
const BLOCKS = new Set(["rest", "crest", "reef", "swell", "level"]);
const place = ({ name }) => (ORDER.includes(name) ? ORDER.indexOf(name) : CONTROLS.includes(name) ? 200 + CONTROLS.indexOf(name) : 100);
const lists = readdirSync(join(HERE, "lists"))
	.filter((name) => name.endsWith(".tsx"))
	.flatMap((name) => {
		const source = readFileSync(join(HERE, "lists", name), "utf8");
		const about = /about:\s*"([^"]+)"/.exec(source)?.[1];
		return about === undefined ? [] : [{ name: basename(name, ".tsx"), about, oklch: /tokens:\s*"oklch"/.test(source), spans: /code:\s*"spans"/.test(source), blocks: BLOCKS.has(basename(name, ".tsx")) }];
	})
	.sort((a, b) => place(a) - place(b) || a.name.localeCompare(b.name));
const oklch = JSON.stringify(lists.filter((each) => each.oklch).map(({ name }) => name));
const spans = JSON.stringify(lists.filter((each) => each.spans).map(({ name }) => name));
const [js, entry] = Object.entries(metafile.outputs).find(([, { entryPoint }]) => entryPoint?.endsWith("main.tsx"));
const page = readFileSync(join(HERE, "index.html"), "utf8")
	.replaceAll("%COMMIT%", commit)
	.replaceAll("%APP%", app)
	.replace("%OKLCH%", oklch)
	.replace("%SPANS%", spans)
	.replaceAll("%JS%", basename(js))
	.replaceAll("%CSS%", basename(entry.cssBundle));
writeFileSync(join(OUT, "bench.html"), page);
const fonts = dirname(require.resolve("@earendil-works/elanor-fonts/niphra-sans.css"));
cpSync(fonts, join(OUT, "fonts"), { recursive: true });
copyFileSync(require.resolve("@earendil-works/design-tokens/pi.css"), join(OUT, "tokens-oklch.css"));
copyFileSync(join(HERE, "tokens-hex.css"), join(OUT, "tokens-hex.css"));
writeFileSync(join(OUT, "index.html"), readFileSync(join(HERE, "lists.html"), "utf8").replaceAll("%COMMIT%", commit).replace("%LISTS%", JSON.stringify(lists)));
rmSync(`${DONE}.old`, { recursive: true, force: true });
if (existsSync(DONE)) renameSync(DONE, `${DONE}.old`);
renameSync(OUT, DONE);
rmSync(`${DONE}.old`, { recursive: true, force: true });
console.log(`${commit}: ${lists.map(({ name }) => name).join(", ")} in ${DONE}`);
