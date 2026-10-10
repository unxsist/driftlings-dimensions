using System;
using Driftlings.Ui;
using Godot;

namespace Driftlings.Play;

/**
 * The calm start's tags in the world (apps/game/src/v2/play/readyStart.ts): in the campaign's
 * first levels, while the Driftlings wait at the portal, a felt tag over the portal ("8 waiting")
 * and one over home, so someone new sees where they come from and where they go. Each sits over
 * its point, or under it when that's up by the HUD's sign and buttons. Tips off: none.
 */
public partial class ReadyTags : CanvasLayer
{
	/** The campaign's first levels (play/texts.ts SOFT_PAR_LEVELS): the ones that tag. */
	public const int EarlyLevels = 5;

	sealed class Tag
	{
		public PanelContainer Pill = null!;
		public Func<Vector3?> At = null!;
		public float Lift, Drop;
	}

	readonly Tag[] _tags = new Tag[2];
	Camera3D _cam = null!;

	/** Whether a level (a campaign key) is one of the first, that speak softly and tag the portal and home. */
	public static bool Early(string level)
	{
		var at = Array.IndexOf(Levels.Campaign.CAMPAIGN3, level);
		return at >= 0 && at < EarlyLevels;
	}

	public static ReadyTags Build(Node parent, Camera3D cam, Func<Vector3?> portal, Func<Vector3?> home, int driftlings)
	{
		var r = new ReadyTags { Name = "ReadyTags", Layer = 4, _cam = cam };
		parent.AddChild(r);
		var head = UiKit.Picture("head_home", 26);
		r._tags[0] = r.Make(head, Words.T("ready.waiting", ("n", driftlings)), portal, 1.9f, -2.2f);
		var ic = new TextureRect { Texture = LineIcons.Get("home", 22), StretchMode = TextureRect.StretchModeEnum.KeepCentered, MouseFilter = Control.MouseFilterEnum.Ignore };
		r._tags[1] = r.Make(ic, Words.T("ready.home"), home, 2.6f, -0.4f);
		r.Visible = false;
		return r;
	}

	Tag Make(Control icon, string text, Func<Vector3?> at, float lift, float drop)
	{
		var pill = UiKit.Panel(UiKit.Pill("cream", 40, 16, 4));
		pill.MouseFilter = Control.MouseFilterEnum.Ignore;
		var row = new HBoxContainer { MouseFilter = Control.MouseFilterEnum.Ignore };
		row.AddThemeConstantOverride("separation", 6);
		row.AddChild(icon);
		row.AddChild(UiKit.Text(text, 16, UiKit.InkStrong, "title", 600));
		pill.AddChild(row);
		AddChild(pill);
		return new Tag { Pill = pill, At = at, Lift = lift, Drop = drop };
	}

	/** Each frame: shown while `show`, each tag following its point on screen. */
	public void Frame(bool show)
	{
		if (Visible != show) Visible = show;
		if (!show) return;
		var view = _cam.GetViewport().GetVisibleRect().Size;
		foreach (var g in _tags)
		{
			if (g.At() is not { } at)
			{
				g.Pill.Visible = false;
				continue;
			}
			var p = at + new Vector3(0, g.Lift, 0);
			var s = _cam.UnprojectPosition(p);
			// Up by the HUD's sign and buttons: under the point instead.
			if (s.Y < 230)
			{
				p = at + new Vector3(0, g.Drop, 0);
				s = _cam.UnprojectPosition(p);
			}
			var size = g.Pill.GetCombinedMinimumSize();
			var off = _cam.IsPositionBehind(p) || s.X < 0 || s.Y < 0 || s.X > view.X || s.Y > view.Y;
			g.Pill.Visible = !off;
			if (!off) g.Pill.Position = (s - size / 2).Round();
		}
	}
}
