// The WebView2 profile of a Pi (PiProfile.cs): its name is the hex SHA-256 of `p4:<key>` (64 lowercase hex characters,
// as WebView2 takes a profile name), the same for the same key in every run and another for another key, also for keys
// that differ only in case or a trailing separator (the app resolves the key; this only names it); a key with a lone
// surrogate is refused, not named as the key with a replacement character would be.
using System.Text;
using Pi.Core;

namespace Pi.Core.Tests;

[TestClass]
public sealed class PiProfileTests
{
	[TestMethod]
	public void TheNameIsTheHexSha256OfTheKeyWithItsPrefix()
	{
		// SHA-256 of "p4:C:\Users\ck\.pi\p4\default", computed apart from the app (shasum -a 256 on the Mac).
		Assert.AreEqual(
			"75e4f6923b84a9aafad2ff0ad62ceba0b1e85c2c69582b9491b96a899362b97e",
			PiProfile.Name(@"C:\Users\ck\.pi\p4\default"));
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
