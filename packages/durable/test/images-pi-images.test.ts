// The pi-images processor (src/images/pi-images/): one library instance per burst of images, dropped `idleMs` after
// the last and then collected; a trap losing only its instance; a module or a promise of one; and the same fitted
// sizes as Photon's processor. Its preparing is run through the shared suites (tools-images, images-fit) with Photon's.
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { createPiImages } from "@earendil-works/pi-durable/images/pi-images";
import { createNodePiImages } from "@earendil-works/pi-durable/images/pi-images/node";
import { compileImages } from "@earendil-works/pi-images";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { createNodePhotonImages } from "../src/images/node.ts";
import { threadedImages } from "../src/images/thread.ts";
import { DEFAULT_IMAGE_LIMITS, type ImageProcessor } from "../src/tools/image-processor.ts";
import { encode, gif, initPhoton, withOrientation } from "./image-fixtures.ts";

let module: WebAssembly.Module;

beforeAll(async () => {
	initPhoton();
	module = await compileImages(
		await readFile(createRequire(import.meta.url).resolve("@earendil-works/pi-images/pi-images.wasm")),
	);
});

const instantiate = WebAssembly.instantiate;

afterEach(() => {
	WebAssembly.instantiate = instantiate;
});

/**
 * `WebAssembly.instantiate`, counted, keeping each instance and its memory weakly (by hand: a vitest spy keeps every
 * result it returns, which would keep the instances alive).
 */
function instances(): {
	readonly made: WeakRef<WebAssembly.Instance>[];
	readonly memories: WeakRef<WebAssembly.Memory>[];
} {
	const made: WeakRef<WebAssembly.Instance>[] = [];
	const memories: WeakRef<WebAssembly.Memory>[] = [];
	const original = instantiate.bind(WebAssembly) as (
		module: WebAssembly.Module,
		imports: WebAssembly.Imports,
	) => Promise<WebAssembly.Instance>;
	WebAssembly.instantiate = (async (source: WebAssembly.Module, imports: WebAssembly.Imports) => {
		const instance = await original(source, imports);
		made.push(new WeakRef(instance));
		memories.push(new WeakRef(instance.exports.memory as WebAssembly.Memory));
		return instance;
	}) as typeof WebAssembly.instantiate;
	return { made, memories };
}

const png = () => encode(400, 100, "png");
const LIMITS = { ...DEFAULT_IMAGE_LIMITS, maxWidth: 200 };

describe("one instance per burst", () => {
	it("shares one instance between images in a row and at once, and opens a new one after idleMs", async () => {
		const { made } = instances();
		const images = createPiImages(module, { idleMs: 50 });
		await images.prepare(png(), "image/png", LIMITS);
		await images.prepare(png(), "image/png", LIMITS);
		await Promise.all([images.prepare(png(), "image/png", LIMITS), images.prepare(png(), "image/png", LIMITS)]);
		// A macrotask apart, within idleMs: still the burst's instance.
		await new Promise((resolve) => setTimeout(resolve, 10));
		await images.prepare(png(), "image/png", LIMITS);
		expect(made.length).toBe(1);
		await new Promise((resolve) => setTimeout(resolve, 100));
		await images.prepare(png(), "image/png", LIMITS);
		expect(made.length).toBe(2);
	});

	it("restarts the idle time with each image", async () => {
		const { made } = instances();
		const images = createPiImages(module, { idleMs: 150 });
		// 100 ms apart, three times: each within 150 ms of the last, though the third is 200 ms after the first.
		for (let index = 0; index < 3; index++) {
			await images.prepare(png(), "image/png", LIMITS);
			await new Promise((resolve) => setTimeout(resolve, 100));
		}
		expect(made.length).toBe(1);
	});

	it("on the Node entry's calling thread, drops the instance idleMs after the last image too", async () => {
		const { made } = instances();
		const images = await createNodePiImages({ worker: false, idleMs: 20 });
		await images.prepare(png(), "image/png", LIMITS);
		await images.prepare(png(), "image/png", LIMITS);
		expect(made.length).toBe(1);
		await new Promise((resolve) => setTimeout(resolve, 100));
		await images.prepare(png(), "image/png", LIMITS);
		expect(made.length).toBe(2);
	});

	it("with idleMs 0, shares it between images prepared one after another, and drops it at the next macrotask", async () => {
		const { made } = instances();
		const images = createPiImages(module, { idleMs: 0 });
		for (let index = 0; index < 3; index++) await images.prepare(png(), "image/png", LIMITS);
		expect(made.length).toBe(1);
		await new Promise((resolve) => setTimeout(resolve, 10));
		await images.prepare(png(), "image/png", LIMITS);
		expect(made.length).toBe(2);
	});

	it("never keeps a Node process alive while it waits to drop the instance", () => {
		// A process that prepared an image with an hour's idleMs exits at once.
		const script = `
			import { readFileSync } from "node:fs";
			import { compileImages } from "@earendil-works/pi-images";
			import { createPiImages } from "@earendil-works/pi-durable/images/pi-images";
			const wasm = readFileSync(${JSON.stringify(createRequire(import.meta.url).resolve("@earendil-works/pi-images/pi-images.wasm"))});
			const images = createPiImages(compileImages(wasm), { idleMs: 3_600_000 });
			const gif = Uint8Array.from(Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64"));
			console.log((await images.prepare(gif, "image/gif", { maxWidth: 10, maxHeight: 10, maxBytes: 1000 }))?.mimeType);
		`;
		const started = performance.now();
		const result = spawnSync(process.execPath, ["--conditions=source", "--input-type=module", "-e", script], {
			cwd: fileURLToPath(new URL("..", import.meta.url)),
			encoding: "utf8",
			timeout: 30_000,
		});
		expect(result.stdout.trim()).toBe("image/gif");
		expect(result.status).toBe(0);
		expect(performance.now() - started).toBeLessThan(10_000);
	});

	it("lets the dropped instance be collected", async () => {
		setFlagsFromString("--expose-gc");
		const gc = runInNewContext("gc") as () => void;
		const { made } = instances();
		const images = createPiImages(module, { idleMs: 0 });
		await images.prepare(png(), "image/png", LIMITS);
		await new Promise((resolve) => setTimeout(resolve, 10));
		// `deref()` keeps its target alive until the current job ends: each check is a job apart from the next `gc()`.
		for (let attempt = 0; attempt < 20; attempt++) {
			gc();
			await new Promise((resolve) => setTimeout(resolve, 10));
			if (made[0]!.deref() === undefined) break;
			await new Promise((resolve) => setTimeout(resolve, 10));
		}
		expect(made[0]!.deref()).toBeUndefined();
	});
});

describe("traps", () => {
	it("answers undefined for an image past the library's memory ceiling, and the next image gets a new instance", async () => {
		const { made } = instances();
		const images = createPiImages(module, { idleMs: 60_000 });
		// A 1x1 GIF on a 16000x16000 screen: its canvas, 1 GB, is past the 512 MiB ceiling.
		expect(await images.prepare(gif(16_000, 16_000), "image/gif", DEFAULT_IMAGE_LIMITS)).toBeUndefined();
		const after = await images.prepare(png(), "image/png", LIMITS);
		expect(after?.resized?.to).toEqual({ width: 200, height: 50 });
		expect(made.length).toBe(2);
	});

	it("gives an image that waited for the instance a trap lost a new one", async () => {
		const { made } = instances();
		const images = createPiImages(module, { idleMs: 60_000 });
		// Both wait for the instance to open; the first traps on it, the second must not run on the closed one.
		const [bomb, after] = await Promise.all([
			images.prepare(gif(16_000, 16_000), "image/gif", DEFAULT_IMAGE_LIMITS),
			images.prepare(png(), "image/png", LIMITS),
		]);
		expect(bomb).toBeUndefined();
		expect(after?.resized?.to).toEqual({ width: 200, height: 50 });
		expect(made.length).toBe(2);
	});

	it("rejects on an error that is not a trap: a bug, not an image; the next image gets a new instance", async () => {
		const original = instantiate.bind(WebAssembly) as (
			module: WebAssembly.Module,
			imports: WebAssembly.Imports,
		) => Promise<WebAssembly.Instance>;
		const bug = new TypeError("a bug in the wrapper");
		let instances = 0;
		WebAssembly.instantiate = (async (source: WebAssembly.Module, imports: WebAssembly.Imports) => {
			const { exports } = await original(source, imports);
			// Only the first instance has the bug.
			if (++instances > 1) return { exports } as unknown as WebAssembly.Instance;
			const fit = () => {
				throw bug;
			};
			// An instance whose `fit` throws a plain error, as the library's own code would on a bug.
			return { exports: { ...exports, fit } } as unknown as WebAssembly.Instance;
		}) as typeof WebAssembly.instantiate;
		const images = createPiImages(module, { idleMs: 60_000 });
		// The second waits for the same instance while the first fails on it.
		const [failed, waiting] = await Promise.allSettled([
			images.prepare(png(), "image/png", LIMITS),
			images.prepare(png(), "image/png", LIMITS),
		]);
		expect(failed).toEqual({ status: "rejected", reason: bug });
		expect(waiting).toMatchObject({ status: "fulfilled", value: { resized: { to: { width: 200, height: 50 } } } });
		expect((await images.prepare(png(), "image/png", LIMITS))?.resized?.to).toEqual({ width: 200, height: 50 });
		expect(instances).toBe(2);
	});

	it("rejects when the module cannot be instantiated, and opens it again for the next image", async () => {
		const failure = new Error("instantiate failed");
		const original = instantiate.bind(WebAssembly);
		let calls = 0;
		WebAssembly.instantiate = ((...args: Parameters<typeof original>) =>
			++calls === 1 ? Promise.reject(failure) : original(...args)) as typeof WebAssembly.instantiate;
		const images = createPiImages(module);
		await expect(images.prepare(png(), "image/png", LIMITS)).rejects.toBe(failure);
		expect((await images.prepare(png(), "image/png", LIMITS))?.mimeType).toBe("image/png");
	});
});

describe("onDropped", () => {
	it("is called once each time an instance is dropped after its idle time, never while one is in use", async () => {
		let dropped = 0;
		const images = createPiImages(module, { idleMs: 50, onDropped: () => dropped++ });
		await images.prepare(png(), "image/png", LIMITS);
		await new Promise((resolve) => setTimeout(resolve, 10));
		await images.prepare(png(), "image/png", LIMITS);
		expect(dropped).toBe(0);
		await new Promise((resolve) => setTimeout(resolve, 100));
		expect(dropped).toBe(1);
		await images.prepare(png(), "image/png", LIMITS);
		await new Promise((resolve) => setTimeout(resolve, 100));
		expect(dropped).toBe(2);
	});

	it("is called for the instance an image failed on, not for an open that failed", async () => {
		let dropped = 0;
		const trapping = createPiImages(module, { idleMs: 60_000, onDropped: () => dropped++ });
		expect(await trapping.prepare(gif(16_000, 16_000), "image/gif", DEFAULT_IMAGE_LIMITS)).toBeUndefined();
		// Not before the failure unwound: in a task of its own.
		expect(dropped).toBe(0);
		await new Promise((resolve) => setTimeout(resolve, 10));
		expect(dropped).toBe(1);
		// The next image's instance is kept for its idle time: no second call.
		await trapping.prepare(png(), "image/png", LIMITS);
		await new Promise((resolve) => setTimeout(resolve, 10));
		expect(dropped).toBe(1);

		const failure = new Error("instantiate failed");
		WebAssembly.instantiate = (async () => {
			throw failure;
		}) as typeof WebAssembly.instantiate;
		let unopened = 0;
		const failing = createPiImages(module, { idleMs: 0, onDropped: () => unopened++ });
		await expect(failing.prepare(png(), "image/png", LIMITS)).rejects.toBe(failure);
		await new Promise((resolve) => setTimeout(resolve, 10));
		expect(unopened).toBe(0);
	});

	it("on the Node entry's calling thread, lets a collection it starts free the dropped instance at once", async () => {
		setFlagsFromString("--expose-gc");
		const gc = runInNewContext("gc") as () => void;
		const { made } = instances();
		let dropped = 0;
		const images = await createNodePiImages({
			worker: false,
			idleMs: 0,
			onDropped: () => {
				gc();
				dropped++;
			},
		});
		await images.prepare(png(), "image/png", LIMITS);
		await new Promise((resolve) => setTimeout(resolve, 10));
		expect(dropped).toBe(1);
		// The hook's one collection, nothing else: `deref()` in a later job than the collection.
		expect(made[0]!.deref()).toBeUndefined();
	});

	// Astra, ERNDL-1340 part 3 review round 1: called from the failure's catch, the hook's collection left the
	// instance's memory live (the failure's frames still reached it).
	it("after a failed image, lets a collection it starts free the instance the image failed on", async () => {
		setFlagsFromString("--expose-gc");
		const gc = runInNewContext("gc") as () => void;
		const { memories } = instances();
		let dropped = 0;
		const images = createPiImages(module, {
			idleMs: 60_000,
			onDropped: () => {
				gc();
				dropped++;
			},
		});
		// Each failure on an instance an image used before: the drop that image armed (and the next one cleared) must
		// not keep it either.
		await images.prepare(png(), "image/png", LIMITS);
		await new Promise((resolve) => setTimeout(resolve, 10));
		// A trap in the library, which closes the job: past the memory ceiling.
		expect(await images.prepare(gif(16_000, 16_000), "image/gif", DEFAULT_IMAGE_LIMITS)).toBeUndefined();
		await new Promise((resolve) => setTimeout(resolve, 10));
		expect(dropped).toBe(1);
		expect(memories[0]!.deref()).toBeUndefined();

		await images.prepare(png(), "image/png", LIMITS);
		await new Promise((resolve) => setTimeout(resolve, 10));
		// An error in the policy's own code, outside the library's calls, which leaves the job open; two images wait for
		// the same job meanwhile, and hold it until their new one opened: a slow open, past the hook's task.
		const bug = new Error("a bug in the policy's code");
		const btoa = globalThis.btoa;
		const counted = WebAssembly.instantiate;
		WebAssembly.instantiate = (async (source: WebAssembly.Module, imports: WebAssembly.Imports) => {
			await new Promise((resolve) => setTimeout(resolve, 50));
			return counted(source, imports);
		}) as typeof WebAssembly.instantiate;
		let thrown = false;
		globalThis.btoa = (data) => {
			if (thrown) return btoa(data);
			thrown = true;
			throw bug;
		};
		try {
			const [failed, ...waited] = await Promise.allSettled([
				images.prepare(png(), "image/png", LIMITS),
				images.prepare(png(), "image/png", LIMITS),
				images.prepare(png(), "image/png", LIMITS),
			]);
			expect(failed).toEqual({ status: "rejected", reason: bug });
			expect(waited.map((result) => result.status)).toEqual(["fulfilled", "fulfilled"]);
		} finally {
			globalThis.btoa = btoa;
		}
		expect(dropped).toBe(2);
		expect(memories[1]!.deref()).toBeUndefined();
	});
});

describe("in a thread", () => {
	it("keeps its instance as long as the thread lives, not a shorter time of its own", async () => {
		// Thread idleMs 5 s; images 1.2 s apart: the thread and its one instance serve both.
		const images = threadedImages(new URL("./image-counting-worker.ts", import.meta.url), 5000, async () => {
			throw new Error("a worker is required");
		});
		const first = await images.prepare(png(), "image/png", LIMITS);
		await new Promise((resolve) => setTimeout(resolve, 1200));
		const second = await images.prepare(png(), "image/png", LIMITS);
		expect([first?.data, second?.data]).toEqual(["1", "1"]);
	}, 30_000);
});

describe("one idle clock for a thread", () => {
	it("keeps the thread's instance while the host still sends images, however long it takes to send the next", async () => {
		// Thread idleMs 100; the host is busy 350 ms between two requests it sends without waiting for the first.
		const images = threadedImages(new URL("./image-counting-worker.ts", import.meta.url), 100, async () => {
			throw new Error("a worker is required");
		});
		expect((await images.prepare(png(), "image/png", LIMITS))?.data).toBe("1");
		const first = images.prepare(png(), "image/png", LIMITS);
		Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 350);
		const second = images.prepare(png(), "image/png", LIMITS);
		expect([(await first)?.data, (await second)?.data]).toEqual(["1", "1"]);
	}, 30_000);
});

describe("createPiImages", () => {
	it("takes a compiled module or a promise of one", async () => {
		const tiny = gif();
		const fromModule = await createPiImages(module).prepare(tiny, "image/gif", DEFAULT_IMAGE_LIMITS);
		const fromPromise = await createPiImages(Promise.resolve(module)).prepare(
			tiny,
			"image/gif",
			DEFAULT_IMAGE_LIMITS,
		);
		expect(fromModule).toEqual({ data: Buffer.from(tiny).toString("base64"), mimeType: "image/gif" });
		expect(fromPromise).toEqual(fromModule);
	});

	it("reads the format from the bytes, and says the declared one changed", async () => {
		const prepared = await createPiImages(module).prepare(png(), "image/webp", LIMITS);
		expect(prepared).toMatchObject({ mimeType: "image/png", convertedFrom: "image/webp" });
	});
});

describe("the same sizes as Photon's processor", () => {
	let photon: ImageProcessor;

	beforeAll(async () => {
		photon = await createNodePhotonImages({ worker: false });
	});

	const cases: readonly { readonly name: string; readonly bytes: () => Uint8Array; readonly type: string }[] = [
		{ name: "4000x1000 PNG", bytes: () => encode(4000, 1000, "png"), type: "image/png" },
		{ name: "3001x2001 PNG", bytes: () => encode(3001, 2001, "png"), type: "image/png" },
		{ name: "6000x2 PNG", bytes: () => encode(6000, 2, "png"), type: "image/png" },
		{ name: "7x5000 PNG", bytes: () => encode(7, 5000, "png"), type: "image/png" },
		...[1, 3, 6, 8].map((orientation) => ({
			name: `2999x1001 JPEG, orientation ${orientation}`,
			bytes: () => withOrientation(encode(2999, 1001, "jpeg"), orientation),
			type: "image/jpeg",
		})),
	];

	for (const { name, bytes, type } of cases) {
		it(`${name}: the same resized size and format`, async () => {
			const ours = await createPiImages(module).prepare(bytes(), type, DEFAULT_IMAGE_LIMITS);
			const theirs = await photon.prepare(bytes(), type, DEFAULT_IMAGE_LIMITS);
			expect({ resized: ours?.resized, mimeType: ours?.mimeType }).toEqual({
				resized: theirs?.resized,
				mimeType: theirs?.mimeType,
			});
		}, 30_000);
	}
});
