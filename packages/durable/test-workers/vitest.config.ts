import { fileURLToPath } from "node:url";
import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";
import { encodeRgba, initPhoton } from "../test/image-fixtures.ts";

const source = (path: string) => fileURLToPath(new URL(path, import.meta.url));

let photo: Uint8Array<ArrayBuffer> | undefined;

/**
 * A 4000x3000 JPEG for images.test.ts, made here in Node on its first request (`env.PHOTO`): made in the isolate,
 * its 46 MiB of pixels would count against the memory the test is about.
 */
function twelveMegapixels(): Uint8Array<ArrayBuffer> {
	if (photo !== undefined) return photo;
	initPhoton();
	const width = 4000;
	const height = 3000;
	const rgba = new Uint8Array(width * height * 4);
	for (let index = 0; index < width * height; index++) {
		const x = index % width;
		const y = Math.floor(index / width);
		rgba.set([(x * 7) % 256, (y * 5) % 256, (x + y) % 256, 255], index * 4);
	}
	photo = new Uint8Array(encodeRgba(rgba, width, height, "jpeg"));
	return photo;
}

// Runs in workerd: the Durable Object storage, alarms, and eviction are Cloudflare's own.
export default defineConfig({
	root: source("."),
	plugins: [
		cloudflareTest({
			wrangler: { configPath: source("./wrangler.jsonc") },
			miniflare: { serviceBindings: { PHOTO: () => new Response(twelveMegapixels()) } },
		}),
	],
	test: {
		name: "durable-workers",
		include: ["*.test.ts"],
		// The hang guard of a case and of a hook, as in Durable's Node config: no case races the machine's speed with a
		// deadline of its own (ERNDL-1412: vitest's 5 s default failed cases in the gates with nothing wrong).
		testTimeout: 120_000,
		hookTimeout: 120_000,
	},
	resolve: {
		conditions: ["source"],
		alias: [
			{ find: /^@earendil-works\/pi-durable$/, replacement: source("../src/index.ts") },
			{ find: /^@earendil-works\/pi-durable\/testing$/, replacement: source("../src/testing/index.ts") },
			{
				find: /^@earendil-works\/pi-durable\/storage\/sqlite\/cloudflare$/,
				replacement: source("../src/storage/sqlite/cloudflare.ts"),
			},
		],
	},
	ssr: { resolve: { conditions: ["source"] } },
});
