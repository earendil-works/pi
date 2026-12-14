// The providers plugin's web facet (target §5, §7): the add dialog's "Model provider" heading, each built-in kind's
// Make and Settings parts over Auth's sign-in form, the model picker, the models row, and `@` mentions of models and
// thinking levels.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { flowOf } from "@earendil-works/p4/v1/auth";
import { Components, componentOf, interfaceHeading, KeyIcon, pluginTitle, thingPage } from "@earendil-works/p4/v1/web";
import { BUILT_IN_MODEL_PROVIDERS, ModelProviderV2 } from "./contract.ts";
import { ModelPicker, ModelsRow } from "./contract.web.ts";
import { BUILT_IN_PROVIDERS } from "./kinds.ts";
import { messages } from "./messages.ts";
import { modelMentionPage } from "./model-mention-web.ts";
import { ModelPickerView } from "./model-picker.tsx";
import {
	ModelProviderStatus,
	ModelsRowView,
	modelProviderSettings,
	SETTINGS_READ,
	STATUS_READ,
} from "./model-provider-settings.tsx";
import { providersPlugin } from "./plugin.ts";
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
		const { name } = BUILT_IN_PROVIDERS[at]!;
		thingPage(self, Kind, {
			title: messages.message("providerText", name),
			icon: KeyIcon,
			views: [],
			configuration: true,
			make: { component: signInMake(flowOf(Kind), name) },
			settings: { component: modelProviderSettings(flowOf(Kind)), read: SETTINGS_READ },
			status: { component: ModelProviderStatus, read: STATUS_READ },
		});
	}
	self.contribute(Components, [componentOf(ModelPicker, ModelPickerView), componentOf(ModelsRow, ModelsRowView)]);
	modelMentionPage(self);
	self.contribute(Translations, messages.translations);
});
