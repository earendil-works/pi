import type { ProviderStreams } from "../types.ts";
import type { AnthropicMessagesSettings } from "./anthropic-messages.ts";
import { lazyApi } from "./lazy.ts";

/** The Anthropic Messages API, loaded on its first request; `settings` apply to every request. */
export const anthropicMessagesApi = (settings?: AnthropicMessagesSettings): ProviderStreams => {
	if (settings === undefined) return lazyApi(() => import("./anthropic-messages.ts"));
	let streams: ProviderStreams | undefined;
	return lazyApi(async () => {
		streams ??= (await import("./anthropic-messages.ts")).anthropicMessagesStreams(settings);
		return streams;
	});
};
