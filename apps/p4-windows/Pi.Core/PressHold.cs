// The person's press on the cover's buttons (Reload, Sign in, Show anyway) while no web view takes it: the cover shows
// the table's buttons while a new web view starts, also one whose browser ends before it started or as the press comes,
// so a press a web view does not take is held, the latest only, and offered to the next web view once its start is
// over, its browser ended meanwhile or not (PiWindow), until one takes it.
namespace Pi.Core;

/// <summary>A press on the cover, held until a web view of <typeparamref name="T"/> takes it.</summary>
public sealed class PressHold<T>
	where T : class
{
	Func<T, bool>? held;

	/// <summary>
	/// The person's <paramref name="press"/> (whether the web view took it): to <paramref name="host"/> now, and held
	/// for the next web view that started unless it took it (none there, one starting or done); one held before is
	/// dropped either way.
	/// </summary>
	public void Press(T? host, Func<T, bool> press) => held = host is not null && press(host) ? null : press;

	/// <summary>
	/// <paramref name="host"/>'s start is over (its browser ended meanwhile or not): the press held, if any, goes to it,
	/// and is held on unless it took it.
	/// </summary>
	public void Started(T host)
	{
		if (held is { } press && press(host)) held = null;
	}
}
