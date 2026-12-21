// The WebView2 profile of a Pi (PiProfile.cs): its name is the hex SHA-256 of `pi-roam:<key>` (64 lowercase hex
// characters, as WebView2 takes a profile name), the same for the same key in every run and another for another key,
// also for keys that differ only in case or a trailing separator (the app resolves the key; this only names it); a key
// with a lone surrogate is refused, not named as the key with a replacement character would be.
using System.Text;
using Pi.Core;

namespace Pi.Core.Tests;

[TestClass]
public sealed class PiProfileTests
{
	[TestMethod]
	public void TheNameIsTheHexSha256OfTheKeyWithItsPrefix()
	{
		// SHA-256 of "pi-roam:C:\Users\ck\AppData\Local\Pi\pis\default", computed apart from the app
		// (printf %s 'pi-roam:C:\Users\ck\AppData\Local\Pi\pis\default' | sha256sum).
		Assert.AreEqual(
			"1fdbefa1530b2b65fde570adf6bcf1f953fe4cde16eff62a8735c6952c351599",
			PiProfile.Name(@"C:\Users\ck\AppData\Local\Pi\pis\default"));
	}

	[TestMethod]
	public void AKeyWithALoneSurrogateIsRefused()
	{
		// Astra, review of the profile follow-up: the default encoder made it the key with U+FFFD, another Pi's profile.
		Assert.ThrowsExactly<EncoderFallbackException>(() => PiProfile.Name("C:\\pi\\\ud800"));
		Assert.AreEqual(64, PiProfile.Name("C:\\pi\\\ufffd").Length);
	}

	[TestMethod]
	public void TheSameKeyGivesTheSameNameAndAnotherKeyAnother()
	{
		Assert.AreEqual(PiProfile.Name(@"C:\pi\one"), PiProfile.Name(@"C:\pi\one"));
		Assert.AreNotEqual(PiProfile.Name(@"C:\pi\one"), PiProfile.Name(@"C:\pi\two"));
		Assert.AreNotEqual(PiProfile.Name(@"C:\pi\one"), PiProfile.Name(@"C:\PI\ONE"));
		Assert.AreNotEqual(PiProfile.Name(@"C:\pi\one"), PiProfile.Name(@"C:\pi\one\"));
	}
}
