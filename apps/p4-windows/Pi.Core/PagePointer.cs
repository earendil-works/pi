// The pointer in the titlebar area as the page hears of it, and the page's answers about it (the bridge's capability
// `pointer`, ERNDL-1474, section 6), in one web view: which point the app gave the page last, with which number, and
// whether the page answered that very pointer with no control at its point, the one thing that lets the window drag
// there (TitlebarLayout marks that point as the window's caption). While the cover is up the page has no titlebar area
// on screen and no pointer: it leaves as the cover rises (`Cover`), as on macOS.
//
// Every pointer given gets a new number (`ask`, growing, never starting again in this web view), and only an answer
// to the pointer given last counts (another is dropped as it comes): an answer that was on its way while the pointer
// left and came back to the same point is for a visit that ended, one to a document or a bridge before is for a page
// that is gone. The page is given the pointer again after each `hello` the app sends, at each `bye`, at a `hello` in
// another version and at a sign-in's start (`GiveAgain`), and an answer counts only with the values of the latest
// `hello` or newer (`Hello`): a pointer sent just before a commit may reach the next document, which answers with a
// number older than the commit's `hello`. A point given and not answered yet is the page's.
namespace Pi.Core;

/// <summary>The pointer as the page hears of it, and where the window may drag.</summary>
/// <param name="send">Gives the page the pointer numbered as the first argument, at the point (none: it left the
/// area).</param>
/// <param name="dragChanged">Takes the point the window may drag from now (none: nowhere), when it changed.</param>
public sealed class PagePointer(Action<long, CssPoint?> send, Action<CssPoint?> dragChanged)
{
	/// <summary>The number of the pointer given last; 0 before the first.</summary>
	long ask;
	/// <summary>The point given last; none while the pointer is not in the area.</summary>
	CssPoint? given;
	/// <summary>The number of the latest <c>hello</c> the app sent: an answer counts with its values or newer.</summary>
	long hello;
	/// <summary>The page's answer to the pointer given last, once it came.</summary>
	PageMessage.Pointer? answer;
	/// <summary>The point the window may drag from, as told last.</summary>
	CssPoint? drag;
	/// <summary>Whether the cover is up: the page then has no titlebar area on screen, and no pointer.</summary>
	bool covered = true;
	Delivery delivery;

	/// <summary>Whether the pointer given last reached the page, as far as the app knows.</summary>
	enum Delivery
	{
		/// <summary>Sent, no failure heard.</summary>
		Sent,

		/// <summary>Its script failed: given again at the next look at the cursor.</summary>
		Lost,

		/// <summary>Given again once after a failure: lost again, left the page's until it moves.</summary>
		GivenAgain,
	}

	/// <summary>
	/// Gives the page <paramref name="at"/> (in the area, or none) when it is not the point given last, or once more
	/// when the one given last was lost; none while the cover is up.
	/// </summary>
	public void Give(CssPoint? at)
	{
		if (covered) at = null;
		if (at != given)
		{
			GiveAgain(at);
		}
		else if (delivery is Delivery.Lost)
		{
			GiveAgain(at);
			delivery = Delivery.GivenAgain;
		}
	}

	/// <summary>
	/// The pointer given last never reached the page (its script failed, a newer one not given since): the next look at
	/// the cursor gives it again, also the same point, once; lost again, the point is left the page's (no drag there)
	/// until the pointer moves or is given again, so a resting cursor makes no failing call each frame. The pointer
	/// asks nothing more of the page: a pointer missed is repaired by the next (the window's model takes the failure
	/// as any script's, PageLink, and asks the page with a fresh <c>hello</c> by its own rule).
	/// </summary>
	public void Lost()
	{
		if (delivery is Delivery.Sent) delivery = Delivery.Lost;
	}

	/// <summary>
	/// The cover is up (<paramref name="up"/>) or down: covered, the page's pointer leaves at once (not at the next look
	/// at the cursor, which may come after the cover went again); uncovered, the next point given goes.
	/// </summary>
	public void Cover(bool up)
	{
		covered = up;
		// Told at every state the window shows: a page that stays shown keeps its pointer.
		if (up) Give(null);
	}

	/// <summary>
	/// Gives the page the point given last again with a new number, also when it did not move: after a <c>hello</c> the
	/// page answers anew, and a bridge that ended answers no more.
	/// </summary>
	public void GiveAgain() => GiveAgain(given);

	/// <summary>The app sent its <c>hello</c> numbered <paramref name="number"/>.</summary>
	public void Hello(long number)
	{
		hello = number;
		Decide();
	}

	/// <summary>
	/// Takes the page's answer if it is to the pointer given last; one to another pointer changes nothing.
	/// </summary>
	public void Take(PageMessage.Pointer answered)
	{
		if (answered.Ask != ask) return;
		answer = answered;
		Decide();
	}

	/// <summary>Gives <paramref name="at"/> with a new number; an answer before counts no more.</summary>
	void GiveAgain(CssPoint? at)
	{
		given = at;
		delivery = Delivery.Sent;
		answer = null;
		send(++ask, at);
		Decide();
	}

	/// <summary>
	/// The point the window may drag from: the point given last, once the page answered that very pointer with no
	/// control there and the latest <c>hello</c>'s values or newer; told when it changed.
	/// </summary>
	void Decide()
	{
		CssPoint? now = answer is { Control: null } free && free.Sequence >= hello ? given : null;
		if (now == drag) return;
		drag = now;
		dragChanged(now);
	}
}
