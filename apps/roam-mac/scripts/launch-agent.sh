# shellcheck shell=bash
# shellcheck disable=SC2154 # $bundle_id and $product_name are scripts/variant.sh's, whose load_variant runs first
# The variant's LaunchAgent for This Mac's pi-env agent (README, "This Mac's agent"): build-app.sh writes it,
# sign-app.sh checks it. Sourced after variant.sh's load_variant.

# shellcheck disable=SC2034 # the variable is the sourcing script's
load_launch_agent() {
	launch_agent_file="Contents/Library/LaunchAgents/$bundle_id.pi-env-agent.plist"
}

# `--pi-env-agent` is PiKit's AgentMode.argument. launchd restarts the job only after a failed exit.
launch_agent() {
	cat <<-PLIST
		<?xml version="1.0" encoding="UTF-8"?>
		<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
		<plist version="1.0">
		<dict>
			<key>Label</key>
			<string>$bundle_id.pi-env-agent</string>
			<key>BundleProgram</key>
			<string>Contents/MacOS/$product_name</string>
			<key>ProgramArguments</key>
			<array>
				<string>Contents/MacOS/$product_name</string>
				<string>--pi-env-agent</string>
			</array>
			<key>RunAtLoad</key>
			<true/>
			<key>KeepAlive</key>
			<dict>
				<key>SuccessfulExit</key>
				<false/>
			</dict>
			<key>ProcessType</key>
			<string>Background</string>
			<key>AssociatedBundleIdentifiers</key>
			<array>
				<string>$bundle_id</string>
			</array>
		</dict>
		</plist>
	PLIST
}
