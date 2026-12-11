# shellcheck shell=sh # sourced by sh scripts only (measure.sh, ui-test-pi.sh)
# The Node the scripts run p4 and the stand-in Pi with (sourced, sets `node`): the one on the PATH (Node 26.3.1 or
# newer), else nvm's default or Homebrew's, since Xcode's scheme actions run without a login shell.
node=$(command -v node || true)
if [ -z "$node" ] && [ -s "${NVM_DIR:-$HOME/.nvm}/nvm.sh" ]; then
	# shellcheck disable=SC1091
	. "${NVM_DIR:-$HOME/.nvm}/nvm.sh" >/dev/null && node=$(nvm which default 2>/dev/null || true)
fi
for candidate in /opt/homebrew/bin/node /usr/local/bin/node; do
	if [ -z "$node" ] && [ -x "$candidate" ]; then node=$candidate; fi
done
[ -n "$node" ] || {
	echo "$(basename "$0"): no node found" >&2
	exit 1
}
