using System;
using System.Collections.Generic;
using Godot;

namespace Driftlings.Ui;

/**
 * What the HUD draws over the world (hud/lanternHud.ts, its `.lh-world` layer): the skill in hand
 * trailing the cursor, a felt badge bobbing over the Driftling a click will go to (with a red ×
 * when it won't work), and over each Driftling its bomb's countdown and small badges of what it
 * carries. Everything is built ahead and only moved, retextured or relabelled when it changes.
 */
public partial class HudMarks : Control
{
	/** A Driftling's marks: the fuse's count and up to four badges of what it carries. */
	sealed class Mark
	{
		public Control Root = null!;
		public TextureRect Fuse = null!;
		public Label Count = null!;
		public readonly TextureRect[] Badges = new TextureRect[4];
		public readonly TextureRect[] Icons = new TextureRect[4];
		public int ShownFuse = -1;
		public int ShownBadges = -1;
		/** The frame it was last wanted in. */
		public int Frame;
		/** When its count last changed (it swells, then settles). */
		public float TickAt;
	}

	const float FuseSize = 40, BadgeSize = 32, TargetSize = 52, CursorSize = 46;
	/** The numbers a fuse shows, made once. */
	static readonly string[] Counts = [.. GenerateCounts()];
	static IEnumerable<string> GenerateCounts()
	{
		for (var i = 0; i < 100; i++) yield return i.ToString();
	}

	/** Each Driftling's marks (kept while it has any, so its count swells in its own place), and the spare ones. */
	readonly Dictionary<int, Mark> _marks = [];
	readonly Stack<Mark> _spare = [];
	readonly List<int> _gone = [];
	int _frame;
	TextureRect _target = null!, _targetIcon = null!, _cursor = null!, _cursorIcon = null!;
	Control _targetX = null!;
	int _targetSkill = -1, _cursorSkill = -1;
	bool _targetOk = true;
	float _t;
	/** Each skill's felt disc and icon, by skill (in the player's colour set). */
	Texture2D[] _disc = [], _icon = [];
	Texture2D _coral = null!;

	public static HudMarks Build(Control parent)
	{
		var m = new HudMarks { Name = "Marks", MouseFilter = MouseFilterEnum.Ignore };
		m.SetAnchorsPreset(LayoutPreset.FullRect);
		parent.AddChild(m);
		m.Recolour();
		m._coral = UiKit.Sprite("disc_coral", FuseSize / 256f);
		(m._target, m._targetIcon) = m.Badge(TargetSize);
		m._targetX = Cross();
		m._targetX.Position = new Vector2(TargetSize - 16, TargetSize - 16);
		m._target.AddChild(m._targetX);
		m._target.PivotOffset = new Vector2(TargetSize / 2, TargetSize / 2);
		(m._cursor, m._cursorIcon) = m.Badge(CursorSize);
		for (var i = 0; i < 16; i++) m._spare.Push(m.NewMark());
		return m;
	}

	/** A felt disc with an icon on it, hidden until wanted. */
	(TextureRect disc, TextureRect icon) Badge(float size, Control? under = null)
	{
		var d = new TextureRect { ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize, StretchMode = TextureRect.StretchModeEnum.KeepAspectCentered, Size = new Vector2(size, size), MouseFilter = MouseFilterEnum.Ignore, Visible = false };
		var ic = new TextureRect { ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize, StretchMode = TextureRect.StretchModeEnum.KeepAspectCentered, MouseFilter = MouseFilterEnum.Ignore };
		ic.Position = new Vector2(size * 0.19f, size * 0.19f);
		ic.Size = new Vector2(size * 0.62f, size * 0.62f);
		d.AddChild(ic);
		(under ?? this).AddChild(d);
		return (d, ic);
	}

	/** The red × on a badge whose click won't work. */
	static Control Cross()
	{
		var box = new PanelContainer { MouseFilter = MouseFilterEnum.Ignore, Size = new Vector2(22, 22) };
		box.AddThemeStyleboxOverride("panel", new StyleBoxFlat
		{
			BgColor = new Color("#c2442f"),
			CornerRadiusTopLeft = 11, CornerRadiusTopRight = 11, CornerRadiusBottomLeft = 11, CornerRadiusBottomRight = 11,
			BorderColor = new Color("#fff4e0"),
			BorderWidthLeft = 2, BorderWidthTop = 2, BorderWidthRight = 2, BorderWidthBottom = 2,
		});
		var x = UiKit.Text("×", 15, Colors.White, "body", 800);
		x.HorizontalAlignment = HorizontalAlignment.Center;
		x.VerticalAlignment = VerticalAlignment.Center;
		box.AddChild(x);
		return box;
	}

	Mark NewMark()
	{
		var m = new Mark { Root = new Control { MouseFilter = MouseFilterEnum.Ignore, Visible = false } };
		AddChild(m.Root);
		m.Fuse = new TextureRect { Texture = _coral, ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize, StretchMode = TextureRect.StretchModeEnum.KeepAspectCentered, Size = new Vector2(FuseSize, FuseSize), MouseFilter = MouseFilterEnum.Ignore, PivotOffset = new Vector2(FuseSize / 2, FuseSize / 2) };
		m.Count = UiKit.Text("", 19, Colors.White, "title", 600);
		m.Count.AddThemeColorOverride("font_shadow_color", new Color(80 / 255f, 20 / 255f, 10 / 255f, 0.8f));
		m.Count.AddThemeConstantOverride("shadow_offset_y", 1);
		m.Count.HorizontalAlignment = HorizontalAlignment.Center;
		m.Count.VerticalAlignment = VerticalAlignment.Center;
		m.Count.SetAnchorsPreset(LayoutPreset.FullRect);
		m.Fuse.AddChild(m.Count);
		m.Root.AddChild(m.Fuse);
		for (var k = 0; k < m.Badges.Length; k++) (m.Badges[k], m.Icons[k]) = Badge(BadgeSize, m.Root);
		return m;
	}

	/** The skills' felt discs and icons again (the colour-safe set switched on or off). */
	public void Recolour()
	{
		var n = Hud.Order.Length;
		if (_disc.Length != n)
		{
			_disc = new Texture2D[n];
			_icon = new Texture2D[n];
		}
		for (var k = 0; k < n; k++)
		{
			_disc[k] = UiKit.Sprite($"disc_{Hud.FeltOf(Hud.Order[k])}", TargetSize / 256f);
			_icon[k] = UiKit.Sprite($"icon_{Hud.Order[k]}", TargetSize * 0.62f / 256f);
		}
		_targetSkill = _cursorSkill = -1;
		foreach (var (_, m) in _marks) m.ShownBadges = -1;
	}

	/** The badge over the Driftling a click goes to (`skill`: its place in Hud.Order; null: none). */
	public void Target(Vector2? at, int skill, bool ok)
	{
		_target.Visible = at != null && skill >= 0;
		if (!_target.Visible) return;
		if (skill != _targetSkill || ok != _targetOk)
		{
			(_targetSkill, _targetOk) = (skill, ok);
			_target.Texture = _disc[skill];
			_targetIcon.Texture = _icon[skill];
			_targetX.Visible = !ok;
			// (The web greys it; a dimmer, cooler felt here, with no shader of its own to compile.)
			_target.Modulate = ok ? Colors.White : new Color(0.72f, 0.7f, 0.72f, 0.85f);
		}
		var bob = Settings.Current.Access.ReduceMotion ? 0 : MathF.Sin(_t * MathF.Tau / 1.1f) * 2.5f - 2.5f;
		_target.Position = at!.Value - new Vector2(TargetSize / 2, TargetSize / 2) + new Vector2(0, bob);
	}

	/** The skill in hand trailing the mouse (`skill` -1: none). */
	public void Cursor(Vector2 at, int skill, bool no)
	{
		_cursor.Visible = skill >= 0;
		if (skill < 0) return;
		if (skill != _cursorSkill)
		{
			_cursorSkill = skill;
			_cursor.Texture = _disc[skill];
			_cursorIcon.Texture = _icon[skill];
		}
		_cursor.Modulate = no ? new Color(0.72f, 0.7f, 0.72f, 1) : Colors.White;
		_cursor.Position = at + new Vector2(14, 12);
	}

	/** Start a frame's marks. */
	public void Begin(float dt)
	{
		_t += dt;
		_frame++;
	}

	/**
	 * Driftling `id`'s marks, its head at `at`: its fuse in whole seconds (0: none) and its badges
	 * (each a place in Hud.Order; -1 past the last).
	 */
	public void Add(int id, Vector2 at, int fuse, int b0, int b1, int b2, int b3)
	{
		if (!_marks.TryGetValue(id, out var m))
		{
			m = _spare.Count > 0 ? _spare.Pop() : NewMark();
			_marks[id] = m;
		}
		m.Frame = _frame;
		m.Root.Visible = true;
		var badges = (b0 + 1) | (b1 + 1) << 5 | (b2 + 1) << 10 | (b3 + 1) << 15;
		var still = Settings.Current.Access.ReduceMotion;
		if (fuse != m.ShownFuse || badges != m.ShownBadges)
		{
			if (fuse != m.ShownFuse) m.TickAt = _t;
			m.ShownFuse = fuse;
			m.ShownBadges = badges;
			m.Fuse.Visible = fuse > 0;
			if (fuse > 0) m.Count.Text = Counts[Math.Min(fuse, Counts.Length - 1)];
			var x = fuse > 0 ? FuseSize + 2 : 0f;
			Span<int> list = [b0, b1, b2, b3];
			for (var k = 0; k < 4; k++)
			{
				var b = m.Badges[k];
				b.Visible = list[k] >= 0;
				if (!b.Visible) continue;
				b.Texture = _disc[list[k]];
				m.Icons[k].Texture = _icon[list[k]];
				b.Position = new Vector2(x, (FuseSize - BadgeSize) / 2);
				x += BadgeSize + 2;
			}
			m.Fuse.Position = Vector2.Zero;
			m.Root.Size = new Vector2(x - 2, FuseSize);
		}
		// Each new second swells the count and lets it settle; the last second keeps pulsing.
		var since = _t - m.TickAt;
		var swell = still ? 0 : fuse == 1 ? 1 - (since % 0.5f) / 0.5f : MathF.Max(0, 1 - since);
		m.Fuse.Scale = Vector2.One * (1 + 0.35f * swell * swell);
		// (Centred over the head, standing on it.)
		m.Root.Position = at - new Vector2(m.Root.Size.X / 2, FuseSize);
	}

	/** End a frame's marks: the ones not wanted go. */
	public void End()
	{
		_gone.Clear();
		foreach (var (id, m) in _marks) if (m.Frame != _frame) _gone.Add(id);
		foreach (var id in _gone)
		{
			var m = _marks[id];
			_marks.Remove(id);
			m.Root.Visible = false;
			m.ShownFuse = m.ShownBadges = -1;
			_spare.Push(m);
		}
	}

	/** Nothing over the world (a card is up, the level is over). */
	public void Clear()
	{
		_target.Visible = _cursor.Visible = false;
		_frame++;
		End();
	}
}
