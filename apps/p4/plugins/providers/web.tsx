// The providers plugin's web facet (target §5, §7).

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { flowOf } from "@earendil-works/p4/v1/auth";
import { Components, componentOf, interfaceHeading, KeyIcon, pluginTitle, thingPage } from "@earendil-works/p4/v1/web";
import { BUILT_IN_MODEL_PROVIDERS, ModelProviderV2 } from "./contract.ts";
import { ModelPicker, ModelsRow, PromptCacheSettings } from "./contract.web.ts";
import { BUILT_IN_PROVIDERS, type BuiltInProvider } from "./kinds.ts";
import { messages } from "./messages.ts";
import { modelMentionPage } from "./model-mention-web.ts";
import { ModelPickerView } from "./model-picker.tsx";
import {
	CACHED_SETTINGS_READ,
	cachedProviderSettings,
	ModelProviderStatus,
	ModelsRowView,
	modelProviderSettings,
	SETTINGS_READ,
	STATUS_READ,
} from "./model-provider-settings.tsx";
import { providersPlugin } from "./plugin.ts";
import { PromptCacheSettingsView } from "./prompt-cache-settings.tsx";
import { signInMake } from "./sign-in-make.tsx";

export default defineFacet((_host, self) => {
	pluginTitle(self, { plugin: providersPlugin.name, title: messages.message("plugin"), icon: KeyIcon });
	// A login is configuration: shared through its place, never on its own (no Share on its face, no invite to it).
	interfaceHeading(self, ModelProviderV2, {
		title: messages.message("modelProvider"),
		icon: KeyIcon,
		face: { share: false },
	});
	for (const [at, Kind] of BUILT_IN_MODEL_PROVIDERS.entries()) {
		// The kinds are declared from `BUILT_IN_PROVIDERS`, in its order.
		const provider: BuiltInProvider = BUILT_IN_PROVIDERS[at]!;
		const flow = flowOf(Kind);
		const parts = {
			title: messages.message("providerText", provider.name),
			icon: KeyIcon,
			views: [],
			configuration: true,
			make: { component: signInMake(flow, provider.name) },
			status: { component: ModelProviderStatus, read: STATUS_READ },
		} as const;
		// A provider whose models have prompt cache tiers also reads and shows its prompt cache settings.
		if (provider.promptCache === true) {
			thingPage(self, Kind, {
				...parts,
				settings: { component: cachedProviderSettings(flow), read: CACHED_SETTINGS_READ },
			});
		} else {
			thingPage(self, Kind, { ...parts, settings: { component: modelProviderSettings(flow), read: SETTINGS_READ } });
		}
	}
	self.contribute(Components, [
		componentOf(ModelPicker, ModelPickerView),
		componentOf(ModelsRow, ModelsRowView),
		componentOf(PromptCacheSettings, PromptCacheSettingsView),
	]);
	modelMentionPage(self);
	self.contribute(Translations, messages.translations);
});
