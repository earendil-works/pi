// The WebView2 profile of the Pi a window shows: each Pi has its own, in the app's one user data folder, so no Pi ever
// receives another's cookies (owner, 2026-11-28: with one profile, the local Pi and a teammate's remote Pi would each
// get the other's cookie on every request, since a browser shares cookies between the ports of one host). As the macOS
// app names its website data store (`apps/roam-mac/PiKit/Sources/Pi/PiDataStore.swift`), the profile's name comes from
// SHA-256 of `pi-roam:<key>`: here all of it, in hex (64 characters, WebView2's longest profile name).
//
// A remote Pi's key is its id (ERNDL-1088). A Pi on this PC's is its data directory by its real path, in upper case,
// until its id is readable (the stand-in's folder for now), resolved once by the app for the Pi's channel and its
// profile alike (`Pi/PiDataDirectory.cs`). The cost: a directory moved, or first seen through a link or a short 8.3
// name before it existed, gets a new profile once it is there; the same happens once when the key becomes the Pi's id.
// The app then signs in again by itself and the Pi's data is untouched, but what the page kept in the browser (its
// local storage) starts empty, and the old profile stays on disk. And two Pis in a case-sensitive directory (as WSL
// marks them) whose names differ only in case share one profile.
using System.Security.Cryptography;
using System.Text;

namespace Pi.Core;

/// <summary>The WebView2 profile of a Pi.</summary>
public static class PiProfile
{
	/// <summary>
	/// The profile's name for the Pi with <paramref name="key"/>: the same key gives the same name in every run. A key
	/// that is no text (a path with a lone surrogate, which Windows allows) is refused: it would name another key's
	/// profile.
	/// </summary>
	public static string Name(string key) =>
		Convert.ToHexStringLower(SHA256.HashData(Strict.GetBytes($"pi-roam:{key}")));

	/// <summary>UTF-8 that throws where the default encoder would put a replacement character.</summary>
	static readonly UTF8Encoding Strict = new(encoderShouldEmitUTF8Identifier: false, throwOnInvalidBytes: true);
}
