// The pointer as the page hears of it (PagePointer.cs): a point is given once, with a new number each time, and again
// with a new number when asked to (after a hello, at a bye), also when it did not move; the window may drag only from
// the point given last, once the page answered that very pointer with no control and the latest hello's values or
// newer; an answer to another pointer, one with a control, one with older values or none yet leaves the point the
// page's, and a new point or a pointer given again takes back what an answer allowed; as the cover rises the pointer
// leaves at once, none is given while it is up, and the point goes anew once it went.
using Pi.Core;

namespace Pi.Core.Tests;

[TestClass]
public sealed class PagePointerTests
{
	readonly List<(long Ask, CssPoint? At)> sent = [];
	readonly List<CssPoint?> drags = [];
	PagePointer pointer = null!;

	static readonly CssPoint Here = new(300, 20), There = new(310, 20);

	/// <summary>A pointer for a page the cover went from.</summary>
	[TestInitialize]
	public void Make()
	{
		pointer = new PagePointer((ask, at) => sent.Add((ask, at)), drags.Add);
		pointer.Cover(false);
	}

	static PageMessage.Pointer Answer(long sequence, long ask, CssRect? control = null) => new(sequence, ask, control);

	[TestMethod]
	public void APointIsGivenOnceWithANewNumberAndAgainWhenAsked()
	{
		pointer.Give(null);
		Assert.AreEqual(0, sent.Count, "nothing to say before the pointer came");
		pointer.Give(Here);
		pointer.Give(Here);
		pointer.Give(There);
		pointer.GiveAgain();
		pointer.Give(null);
		pointer.GiveAgain();
		CollectionAssert.AreEqual(
			new (long, CssPoint?)[] { (1, Here), (2, There), (3, There), (4, null), (5, null) }, sent);
	}

	[TestMethod]
	public void ACoveredPageHasNoPointerFromTheMomentTheCoverRises()
	{
		// Astra, review of the migration, round 2: the point went on after a hello until the next look at the cursor,
		// and none left at all when the cover went before it.
		pointer.Hello(1);
		pointer.Give(Here);
		pointer.Take(Answer(1, 1));
		pointer.Cover(true);
		CollectionAssert.AreEqual(new (long, CssPoint?)[] { (1, Here), (2, null) }, sent, "at once, with no look");
		CollectionAssert.AreEqual(new CssPoint?[] { Here, null }, drags);
		pointer.Give(Here);
		pointer.GiveAgain();
		CollectionAssert.AreEqual(new (long, CssPoint?)[] { (1, Here), (2, null), (3, null) }, sent, "covered");
		// Uncovered, the next look gives the point anew.
		pointer.Cover(false);
		pointer.Give(Here);
		CollectionAssert.AreEqual(new (long, CssPoint?)[] { (1, Here), (2, null), (3, null), (4, Here) }, sent);
	}

	[TestMethod]
	public void APointerLostIsGivenAgainAtTheNextLookAndAsksNothingMore()
	{
		// Astra, review of the migration, round 6: a pointer's failure asked the page again and could sign in again. The
		// pointer itself asks nothing more; the model takes the failure as any script's, with one fresh hello by its own
		// rule (PageLink), never a sign-in.
		pointer.Give(Here);
		pointer.Lost();
		pointer.Give(Here);
		pointer.Give(Here);
		CollectionAssert.AreEqual(new (long, CssPoint?)[] { (1, Here), (2, Here) }, sent, "once again, the same point");
		// Lost again, a resting cursor makes no call each look; a move or a pointer given again goes (Astra, round 6).
		pointer.Lost();
		for (int look = 0; look < 5; look++) pointer.Give(Here);
		Assert.AreEqual(2, sent.Count, "no more while it rests");
		pointer.Give(There);
		pointer.Lost();
		pointer.Give(There);
		CollectionAssert.AreEqual(
			new (long, CssPoint?)[] { (1, Here), (2, Here), (3, There), (4, There) }, sent, "moved: once again");
		pointer.Lost();
		pointer.GiveAgain();
		pointer.Lost();
		pointer.Give(There);
		Assert.AreEqual(6, sent.Count, "given again: once again");
	}

	[TestMethod]
	public void APageThatStaysShownKeepsItsPointer()
	{
		// Astra, review of the migration, round 2: told again that it is shown (a hello asked again after a failed
		// script), the page lost its point, and the pointer given again after the hello was none.
		pointer.Hello(1);
		pointer.Give(Here);
		pointer.Take(Answer(1, 1));
		pointer.Cover(false);
		CollectionAssert.AreEqual(new (long, CssPoint?)[] { (1, Here) }, sent);
		CollectionAssert.AreEqual(new CssPoint?[] { Here }, drags);
		pointer.Hello(2);
		pointer.GiveAgain();
		CollectionAssert.AreEqual(new (long, CssPoint?)[] { (1, Here), (2, Here) }, sent);
	}

	[TestMethod]
	public void TheWindowDragsOnlyFromThePointTheLatestPointerAnsweredFreeWithTheLatestHellosValues()
	{
		pointer.Hello(4);
		pointer.Give(Here);
		pointer.Take(Answer(4, 1, new CssRect(290, 4, 30, 32)));
		Assert.AreEqual(0, drags.Count, "a control there");
		pointer.Take(Answer(3, 1));
		Assert.AreEqual(0, drags.Count, "the values of a hello before");
		pointer.Take(Answer(4, 1));
		CollectionAssert.AreEqual(new CssPoint?[] { Here }, drags);
		// The page's answer changes while the pointer rests.
		pointer.Take(Answer(5, 1, new CssRect(290, 4, 30, 32)));
		CollectionAssert.AreEqual(new CssPoint?[] { Here, null }, drags);
		pointer.Take(Answer(5, 1));
		// A new point: the page's until answered; a late answer to the point before counts for nothing.
		pointer.Give(There);
		pointer.Take(Answer(5, 1));
		CollectionAssert.AreEqual(new CssPoint?[] { Here, null, Here, null }, drags);
		pointer.Take(Answer(5, 2));
		CollectionAssert.AreEqual(new CssPoint?[] { Here, null, Here, null, There }, drags);
	}

	[TestMethod]
	public void AHelloOrAByeTakesBackWhatAnAnswerAllowed()
	{
		pointer.Hello(1);
		pointer.Give(Here);
		pointer.Take(Answer(1, 1));
		// A new hello: the answer's values are older now, and the pointer is given again.
		pointer.Hello(2);
		CollectionAssert.AreEqual(new CssPoint?[] { Here, null }, drags);
		pointer.GiveAgain();
		pointer.Take(Answer(1, 1));
		pointer.Take(Answer(1, 2));
		Assert.AreEqual(2, drags.Count, "an answer to the pointer before, or with the values before");
		pointer.Take(Answer(2, 2));
		CollectionAssert.AreEqual(new CssPoint?[] { Here, null, Here }, drags);
		// A bye: given again, the answer forgotten.
		pointer.GiveAgain();
		CollectionAssert.AreEqual(new CssPoint?[] { Here, null, Here, null }, drags);
	}
}
