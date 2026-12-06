// The Pi's origin (PiOrigin.cs): an address is on it with the same scheme, host and port, a default port
// written or not and the host in any case or in its ASCII or Unicode form, and on nothing before the app signed in; a
// page writes it as `location.origin` does, without a default port or a user name, its host in ASCII; an address's
// route is its path, query and fragment as written.
using Pi.Core;

namespace Pi.Core.Tests;

[TestClass]
public sealed class PiOriginTests
{
	static readonly Uri Pi = new("http://127.0.0.1:8789");

	[TestMethod]
	public void AnAddressesRouteIsItsPathQueryAndFragmentAsWritten()
	{
		Assert.AreEqual("/w/%7Eme?q=%41#f%20x", PiOrigin.Route("http://127.0.0.1:8789/w/%7Eme?q=%41#f%20x"));
		Assert.AreEqual("/%5Fp4/notes", PiOrigin.Route("http://127.0.0.1:8789/%5Fp4/notes"));
		Assert.AreEqual("/", PiOrigin.Route("http://127.0.0.1:8789/"));
		Assert.AreEqual("/?a=/b", PiOrigin.Route("http://127.0.0.1:8789?a=/b"), "no path, a slash in the query");
		Assert.AreEqual("/w/%7Eme", PiOrigin.Path("http://127.0.0.1:8789/w/%7Eme?q=%41#f%20x"));
		Assert.AreEqual("/a", PiOrigin.Path("http://127.0.0.1:8789/a#b?c"));
	}

	[TestMethod]
	public void AnAddressIsOnThePisOriginWithItsSchemeHostAndPort()
	{
		Assert.IsTrue(PiOrigin.Contains("http://127.0.0.1:8789/w/session#x", Pi));
		Assert.IsTrue(PiOrigin.Contains("http://127.0.0.1:8789", Pi));
		Assert.IsFalse(PiOrigin.Contains("http://127.0.0.1:8790/", Pi));
		Assert.IsFalse(PiOrigin.Contains("http://localhost:8789/", Pi));
		Assert.IsFalse(PiOrigin.Contains("https://127.0.0.1:8789/", Pi));
		Assert.IsFalse(PiOrigin.Contains("about:blank", Pi));
		Assert.IsFalse(PiOrigin.Contains("not a url", Pi));
		Assert.IsFalse(PiOrigin.Contains("http://127.0.0.1:8789/", null));
		var standIn = new Uri("https://pi-stand-in.example");
		Assert.IsTrue(PiOrigin.Contains("https://pi-stand-in.example:443/index.html", standIn));
		Assert.IsTrue(PiOrigin.Contains("https://PI-STAND-IN.example/", standIn));
		Assert.IsFalse(PiOrigin.Contains("https://pi-stand-in.example.evil/", standIn));
	}

	[TestMethod]
	public void APageWritesTheOriginAsLocationOriginDoes()
	{
		Assert.AreEqual("http://127.0.0.1:8789", PiOrigin.Text(Pi));
		Assert.AreEqual(
			"https://pi-stand-in.example", PiOrigin.Text(new Uri("https://pi-stand-in.example:443/index.html")));
		Assert.AreEqual("http://127.0.0.1:8789", PiOrigin.Text(new Uri("http://user:secret@127.0.0.1:8789/")));
	}

	[TestMethod]
	public void AnIPv6HostIsComparedAndWrittenInItsBrackets()
	{
		// Astra, the fixes' review of round 7: written without its brackets, the origin never equalled the page's.
		var loopback = new Uri("http://[::1]:8789");
		Assert.AreEqual("http://[::1]:8789", PiOrigin.Text(loopback));
		Assert.AreEqual("http://[::1]", PiOrigin.Text(new Uri("http://[::1]/")));
		Assert.IsTrue(PiOrigin.Contains("http://[::1]:8789/index.html", loopback));
		Assert.IsFalse(PiOrigin.Contains("http://[::1]:8790/", loopback));
		Assert.IsFalse(PiOrigin.Contains("http://127.0.0.1:8789/", loopback));
	}

	[TestMethod]
	public void AHostWithNonAsciiLettersIsComparedAndWrittenInItsAsciiForm()
	{
		// WebView2 and `location.origin` give the host in its ASCII (punycode) form; a channel may answer either (Opus,
		// review round 7).
		var unicode = new Uri("https://bücher.example:8443");
		var ascii = new Uri("https://xn--bcher-kva.example:8443");
		foreach (var origin in new[] { unicode, ascii })
		{
			Assert.IsTrue(PiOrigin.Contains("https://xn--bcher-kva.example:8443/index.html", origin), origin.ToString());
			Assert.IsTrue(PiOrigin.Contains("https://bücher.example:8443/index.html", origin), origin.ToString());
			Assert.IsFalse(PiOrigin.Contains("https://xn--bcher-kva.example/", origin), origin.ToString());
			Assert.AreEqual("https://xn--bcher-kva.example:8443", PiOrigin.Text(origin));
		}
	}
}
