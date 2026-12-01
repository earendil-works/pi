import type { ModelRuntime } from "../core/model-runtime.ts";
import { createLlamaProvider } from "../extensions/llama/provider.ts";

/**
 * Register providers that built-in extensions add at session startup.
 *
 * The auth CLI commands create a ModelRuntime without loading extensions, so providers registered
 * through `pi.registerProvider` (such as llama.cpp) are otherwise unknown to them (#12096).
 */
export function registerBuiltInAuthProviders(modelRuntime: ModelRuntime): void {
	modelRuntime.registerNativeProvider(createLlamaProvider().provider);
}
