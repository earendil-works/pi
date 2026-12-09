// The worker thread of `createNodePhotonImages()`: Photon prepares images here, off the caller's event loop.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createPhotonImages } from "./index.ts";
import { serveImages } from "./thread.ts";

serveImages(
	createPhotonImages(readFileSync(createRequire(import.meta.url).resolve("@silvia-odwyer/photon/photon_rs_bg.wasm"))),
);
