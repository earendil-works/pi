// The entry of a code-mode script's worker thread in the release (`dist/codemode-worker.js`, a bundle of its own beside
// the session worker's): pi-codemode's worker, which runs one script's QuickJS VM. Bundled, pi-codemode would look for
// its worker file next to the bundle that holds it, which is the session worker itself; from source it finds its own.
import "@earendil-works/pi-codemode/worker";
