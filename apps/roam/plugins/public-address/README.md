# Public address

The host names this Pi answers on besides localhost. Pi's HTTP server refuses a request whose `Host` is neither a
loopback name nor a name a plugin allows (a guard against DNS rebinding), so a Pi behind a reverse proxy or a tunnel
(Caddy, nginx, a Cloudflare tunnel) needs the name the proxy forwards with (`p4.example.com`).

The plugin seeds one **Public address** at Pi. Its Settings list the host names: everyone at Viewer reads them, an
Admin of Pi adds, changes and removes them (a person in Settings, an agent with `pi__public_address__address__configure`;
a session's own agents only read them, `__config`). **Agents in here can change this** (`manage`, on unless set) off, or
where the address doesn't come down (a closed place), agents have neither tool. A change applies from the next request on. Changing or removing
the name the page is open on asks first: the page stops working. It says nothing about TLS, DNS or the forwarding:
those are the proxy's. A proxy on another machine or outside a container needs the Pi listening beyond loopback
(`pi-roam --host 0.0.0.0`); before any host name is listed, `pi-roam --public-host <name>` admits one for that server,
so the first sign-in works through the proxy (Pi Roam's `README.md`, also for the clear-text hop from the proxy). Its
name shows among the names other plugins allow, and removing it here doesn't end it: `pi-roam stop` does.

The first host name is the Pi's public address (`PublicAddresses`' `host` address, as https): invite links and copied
addresses (Copy link) open there, also from a page on localhost, unless a relay's address ranks first (Radius's,
while remote access is on). A device link never goes through the relay (it couldn't sign anyone in there): it opens
at the host name.

Under the host names, **Sign in from another device** offers the sign-in plugin's **Sign in another device** to
everyone who sees the Settings: a one-time link that signs one more browser in as the person asking, at the first
host name here (as https) unless the page is open on one of them; with none, at the page's own address
(`plugins/sign-in/README.md`).

Where a link would work only on this device (an invite link, or Sign in another device, on a Pi with no host name),
whoever may change the host names sees why a host name helps and **Add a host name**, opening these Settings
(`PublicAddressParts`).
