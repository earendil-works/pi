#!/bin/bash
# Starts Pi Roam 1.13.0 to try it beside the installed one. Everything it keeps (its Pi, its settings, its web data) is in the
# folder ~/pi-1.13-try, and its Pi has a port of its own: the installed app, its Pis and plugins stay as they are.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd -P)
home=$HOME/pi-1.13-try
config=$home/.config/pi/server/default/pi.json
if [ ! -e "$config" ]; then
	mkdir -p "$(dirname "$config")"
	chmod 700 "$home"
	port=$(perl -MIO::Socket::INET -e 'print IO::Socket::INET->new(LocalAddr => "127.0.0.1", LocalPort => 0, Listen => 1)->sockport')
	(umask 077 && echo "{\"port\":$port}" >"$config")
fi
# macOS refuses a downloaded app Apple has not checked; this one is a build of ours without Apple's check.
xattr -dr com.apple.quarantine "$here"
open -n --env "CFFIXED_USER_HOME=$home" "$here/Pi Roam Dev.app"
