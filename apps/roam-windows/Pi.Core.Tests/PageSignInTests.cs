// The sign-in's scripts (PageSignIn.cs): the document they run in is the Pi's `/_pi-roam/signed-in` on its origin only;
// each script's answer is read as the table's result, anything else a failure; an owner link's token (the owner's route
// under `/_pi-roam/` or the old `/_p4/`) is its fragment as written, escapes kept, and none for a link on another
// origin or without one; it goes into the script as a JavaScript string whatever it holds, and is posted to the link's
// path; each script checks the document it runs in; their requests follow no redirect, fail after 5 s and take only a
// 200, and a refused sign-in is forgotten only while it is the one read. The scripts' behaviour in a page is the UI
// tests' (WindowTests).
using System.Text.Json;
using Pi.Core;

namespace Pi.Core.Tests;

[TestClass]
public sealed class PageSignInTests
{
	static readonly Uri Pi = new("http://127.0.0.1:8789");

	/// <summary>The owner's route as Pi Roam names it.</summary>
	const string OwnerPath = "/_pi-roam/sign-in/owner/";

	[TestMethod]
	public void TheSignInsDocumentIsThePisSignedInPathOnItsOrigin()
	{
		Assert.AreEqual("http://127.0.0.1:8789/_pi-roam/signed-in", PageSignIn.Address(Pi));
		Assert.IsTrue(PageSignIn.Is("http://127.0.0.1:8789/_pi-roam/signed-in", Pi));
		Assert.IsTrue(PageSignIn.Is("http://127.0.0.1:8789/_pi-roam/signed-in?x#y", Pi), "its query and fragment aside");
		Assert.IsFalse(PageSignIn.Is("http://127.0.0.1:8790/_pi-roam/signed-in", Pi), "another port");
		Assert.IsFalse(PageSignIn.Is("http://127.0.0.1:8789/_pi-roam/signed-in/", Pi), "another path");
		// Its path as written: an escaped spelling is another (Astra, the recovery's review round 6: a page's own route
		// so spelled, kept for a new web view, was cancelled as the sign-in's document).
		Assert.IsFalse(PageSignIn.Is("http://127.0.0.1:8789/%5Fp4/signed-in", Pi), "an escaped spelling");
		Assert.IsFalse(PageSignIn.Is("http://127.0.0.1:8789/", Pi));
	}

	[TestMethod]
	public void EachScriptsAnswerIsReadAsTheTablesResultAndAnythingElseAsAFailure()
	{
		Assert.AreEqual(SignInCheck.Valid, PageSignIn.Checked("valid"));
		Assert.AreEqual(SignInCheck.None, PageSignIn.Checked("none"));
		Assert.AreEqual(SignInCheck.Refused, PageSignIn.Checked("refused"));
		Assert.AreEqual(SignInCheck.Failed, PageSignIn.Checked("failed"));
		Assert.AreEqual(SignInCheck.Failed, PageSignIn.Checked("Valid"));
		Assert.AreEqual(Redemption.Kept, PageSignIn.Redeemed("kept"));
		Assert.AreEqual(Redemption.Refused, PageSignIn.Redeemed("refused"));
		Assert.AreEqual(Redemption.Failed, PageSignIn.Redeemed("failed"));
		Assert.AreEqual(Redemption.Failed, PageSignIn.Redeemed(""));
	}

	[TestMethod]
	public void AnOwnerLinksTokenIsItsFragmentAsWrittenAndOnlyOnThePisOrigin()
	{
		// As Pi Roam's link page reads it (`location.hash.slice(1)`): escapes kept (Opus, review round 5 of the
		// migration: the link's display form undid some).
		Assert.AreEqual("a%2Bb%3D%26c%20d",
			PageSignIn.Token(new Uri("http://127.0.0.1:8789/_pi-roam/sign-in/owner/#a%2Bb%3D%26c%20d"), Pi));
		// Another Pi's token is never posted to this one, and a link without one gives none (Opus, Astra, sign-in review
		// round 1: it was posted to the window's Pi, or posted empty and spent a second link).
		Assert.IsNull(PageSignIn.Token(new Uri("http://127.0.0.1:8790/_pi-roam/sign-in/owner/#t"), Pi), "another port");
		Assert.IsNull(
			PageSignIn.Token(new Uri("https://127.0.0.1:8789/_pi-roam/sign-in/owner/#t"), Pi), "another scheme");
		Assert.IsNull(PageSignIn.Token(new Uri("http://127.0.0.1:8789/_pi-roam/sign-in/owner/"), Pi), "no token");
		Assert.IsNull(
			PageSignIn.Token(new Uri("http://127.0.0.1:8789/_pi-roam/sign-in/invite/#t"), Pi), "an invite link");
		Assert.IsNull(PageSignIn.Token(new Uri("http://127.0.0.1:8789/_pi-roam/sign-in/owner/#"), Pi), "an empty one");
		// Pi Roam serves its sign-in routes under the old `/_p4/` too: either is the owner's route.
		Assert.AreEqual("t", PageSignIn.Token(new Uri("http://127.0.0.1:8789/_p4/sign-in/owner/#t"), Pi));
		Assert.IsNull(PageSignIn.Token(new Uri("http://127.0.0.1:8789/_p4/sign-in/invite/#t"), Pi), "an invite link");
	}

	[TestMethod]
	public void AnOwnerLinksTokenGoesIntoTheScriptAsAJavaScriptString()
	{
		StringAssert.Contains(PageSignIn.Redeem(Pi, OwnerPath, "a%2Bb"), "JSON.stringify({ token: \"a%2Bb\" })");
		// A token that could end the string or the script stays inside it.
		const string odd = "x\"</script>\u2028y";
		string script = PageSignIn.Redeem(Pi, OwnerPath, odd);
		int start = script.IndexOf("token: ", StringComparison.Ordinal) + "token: ".Length;
		int end = script.IndexOf(" })", start, StringComparison.Ordinal);
		using var token = JsonDocument.Parse(script[start..end]);
		Assert.AreEqual(odd, token.RootElement.GetString());
		Assert.IsFalse(script.Contains("</script>", StringComparison.Ordinal));
		Assert.IsFalse(script.Contains('\u2028', StringComparison.Ordinal));
	}

	[TestMethod]
	public void EachScriptChecksTheDocumentItRunsIn()
	{
		const string guard =
			"if (location.origin !== \"http://127.0.0.1:8789\" || location.pathname !== \"/_pi-roam/signed-in\") " +
			"return \"failed\";";
		StringAssert.Contains(PageSignIn.Check(Pi), guard);
		StringAssert.Contains(PageSignIn.Redeem(Pi, OwnerPath, "t"), guard);
	}

	[TestMethod]
	public void TheScriptsRequestsFollowNoRedirectFailAfterFiveSecondsAndTakeOnlyA200()
	{
		// Opus, sign-in review round 1: the check followed redirects, took any 2xx and had no time limit (a Pi that never
		// answered left the window checking for good).
		const string request = "cache: \"no-store\", redirect: \"error\", signal: AbortSignal.timeout(5000)";
		string check = PageSignIn.Check(Pi);
		string redeem = PageSignIn.Redeem(Pi, OwnerPath, "t");
		StringAssert.Contains(check, request);
		StringAssert.Contains(redeem, request);
		StringAssert.Contains(check, "return response.status === 200 ? \"valid\" : \"failed\";");
		// To the Pi's origin written out, whatever the document's base (Opus, sign-in review round 2).
		StringAssert.Contains(check, "fetch(\"http://127.0.0.1:8789/_pi-roam/signed-in\", {");
		StringAssert.Contains(redeem, "fetch(\"http://127.0.0.1:8789/_pi-roam/sign-in/owner/\", {");
		// To the link's own path: an owner link under `/_pi-roam/` is posted there.
		StringAssert.Contains(
			PageSignIn.Redeem(Pi, "/_pi-roam/sign-in/owner/", "t"),
			"fetch(\"http://127.0.0.1:8789/_pi-roam/sign-in/owner/\", {");
		StringAssert.Contains(redeem, "if (response.status !== 200) return \"failed\";");
		// A refused sign-in is forgotten only while it is still the one read (another window may have kept a new one).
		StringAssert.Contains(
			check, "if (localStorage.getItem(\"pi.sign-in\") === token) localStorage.removeItem(\"pi.sign-in\");");
	}
}
