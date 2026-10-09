using System;
using System.Collections.Generic;
using Godot;

namespace Driftlings.Ui;

/**
 * The main menu's wayfinder (apps/game/src/v2/menu.ts, menu.css): a signpost on a little floating
 * islet of its own, a plank for every way you can go, each painted in its item's colour and nailed
 * to the post, pointing left and right in turn. The post bobs slowly; a plank swings toward where it
 * points under the pointer or the keyboard's focus. On a short screen the planks fork off both sides
 * of the post instead of standing in one column, so they stay big enough to read and tap.
 * The signpost sprite is 760 × 1950 px, shown at half size: the top 420 px (cap, arm, lantern) and
 * the bottom 965 px (the lower post and the islet) stay as they are, the plain post between them
 * stretches to fit the planks.
 */
public partial class Wayfinder : Control
{
	/** One plank: its words, its picture (an icon, "head" or "heads"), its colour, what it does. */
	public sealed record Item(string Id, string Label, string Icon, string Felt, Action? Go, bool Soon = false);

	const float PlankW = 300, PlankH = 62;
	/** The post's own size (at half the sprite's), and the room above and below the planks. */
	const float Width = 380, PadTop = 107, PadBottom = 327;

	readonly List<Item> _items;
	readonly Control _post, _menu, _sitter;
	readonly List<Plank> _planks = [];
	float _t;
	bool _fork;

	public Wayfinder(List<Item> items)
	{
		_items = items;
		MouseFilter = MouseFilterEnum.Ignore;
		_post = new NinePatchRect
		{
			Texture = UiKit.Sprite("wayfinder", 0.5f),
			PatchMarginTop = 210,
			PatchMarginBottom = 483,
			MouseFilter = MouseFilterEnum.Ignore,
		};
		AddChild(_post);
		_sitter = new TextureRect { Texture = UiKit.Sprite("plush_sit", 62f / 216f), MouseFilter = MouseFilterEnum.Ignore, RotationDegrees = -4, ZIndex = 3 };
		AddChild(_sitter);
		_menu = new Control { MouseFilter = MouseFilterEnum.Ignore };
		AddChild(_menu);
		for (var i = 0; i < items.Count; i++)
		{
			var p = new Plank(items[i], i % 2 == 0, i);
			_planks.Add(p);
			_menu.AddChild(p);
		}
		Lay(false);
	}

	/** The signpost's size before it's scaled to fit. */
	public Vector2 Natural => _fork ? new Vector2(600, Math.Max(633, 70 + PlankH + (_planks.Count - 1) * (PlankH - 28) + 140)) : new Vector2(Width, PadTop + _planks.Count * (PlankH + 2) + PadBottom);

	/** Planks in a column (or forked off both sides), and the post round them. */
	void Lay(bool fork)
	{
		_fork = fork;
		var size = Natural;
		Size = size;
		PivotOffset = new Vector2(size.X, size.Y);
		if (!fork)
		{
			_post.Position = Vector2.Zero;
			_post.Size = size;
			_post.Visible = true;
			_sitter.Visible = true;
			_sitter.Position = new Vector2(size.X / 2 - 160, size.Y - 236 - 62 * 359f / 216);
			for (var i = 0; i < _planks.Count; i++) _planks[i].Home = new Vector2((size.X - PlankW) / 2 + _planks[i].Dx(false), PadTop + i * (PlankH + 2));
		}
		else
		{
			// The post keeps its cap, arm and islet (no plain middle), and too little room for the plush.
			_post.Position = new Vector2(size.X / 2 - 190, 0);
			_post.Size = new Vector2(380, size.Y);
			_sitter.Visible = false;
			for (var i = 0; i < _planks.Count; i++) _planks[i].Home = new Vector2((size.X - PlankW) / 2 + _planks[i].Dx(true), 70 + i * (PlankH - 28));
		}
		foreach (var p in _planks) p.Settle();
	}

	/**
	 * Fit into `room` (screen px), standing on its foot at the room's bottom right: a column if it can
	 * be read that way, else forked.
	 */
	public void Fit(Rect2 room)
	{
		float Fits(bool fork)
		{
			Lay(fork);
			return MathF.Min(1, MathF.Min(room.Size.Y / Natural.Y, room.Size.X / Natural.X));
		}
		var straight = Fits(false);
		var forked = Fits(true);
		var fork = straight < 0.62f && forked > straight;
		var k = fork ? forked : straight;
		Lay(fork);
		Scale = Vector2.One * k;
		Position = room.End - Natural;
	}

	/** The plank to focus first (Play). */
	public void FocusFirst() => _planks.Find(p => !p.Off)?.GrabFocus();

	public override void _Process(double delta)
	{
		if (!Ui.Settings.Current.Access.ReduceMotion) _t += (float)delta;
		// The post and the planks bob together, slowly (9 s each way).
		var bob = -5 * (0.5f - 0.5f * MathF.Cos(_t / 9 * MathF.PI));
		_post.Position = new Vector2(_post.Position.X, bob);
		_menu.Position = new Vector2(0, bob);
		_sitter.Position = new Vector2(_sitter.Position.X, Size.Y - 236 - 62 * 359f / 216 + bob);
	}

	/** One plank: the painted sprite (mirrored to point left), nails where it meets the post, the icon and words. */
	sealed partial class Plank : Button
	{
		readonly Item _item;
		readonly bool _left;
		readonly int _i;
		readonly Control _icon;
		float _hover;
		public Vector2 Home;
		public bool Off => _item.Soon || _item.Go == null;

		public Plank(Item item, bool left, int i)
		{
			_item = item;
			_left = left;
			_i = i;
			Flat = true;
			FocusMode = FocusModeEnum.All;
			Size = new Vector2(PlankW, PlankH);
			PivotOffset = new Vector2(PlankW / 2, PlankH / 2);
			MouseDefaultCursorShape = Off ? CursorShape.Arrow : CursorShape.PointingHand;
			foreach (var st in new[] { "normal", "hover", "pressed", "focus", "disabled", "hover_pressed" }) AddThemeStyleboxOverride(st, new StyleBoxEmpty());
			var felt = Off ? "stone" : item.Felt;
			var wood = new NinePatchRect { Texture = UiKit.Sprite($"wayplank_{felt}", 0.5f), PatchMarginLeft = 35, PatchMarginRight = 55, MouseFilter = MouseFilterEnum.Ignore, Size = Size };
			var turn = new Control { MouseFilter = MouseFilterEnum.Ignore, Size = Size, PivotOffset = Size / 2, Scale = new Vector2(left ? -1 : 1, 1) };
			turn.AddChild(wood);
			AddChild(turn);
			// Two nails where the plank crosses the post (the post is the plank's centre).
			AddChild(new Nails { Position = new Vector2(PlankW / 2 - Dx(false) - 4, 7), Size = new Vector2(8, PlankH - 16), MouseFilter = MouseFilterEnum.Ignore });
			var row = new HBoxContainer { Alignment = BoxContainer.AlignmentMode.Center, MouseFilter = MouseFilterEnum.Ignore, Size = Size };
			row.AddThemeConstantOverride("separation", 10);
			row.SetAnchorsPreset(LayoutPreset.FullRect, true);
			row.OffsetLeft = left ? 52 : 22;
			row.OffsetRight = left ? -22 : -52;
			row.OffsetBottom = -2;
			AddChild(row);
			_icon = IconOf(item.Icon);
			row.AddChild(_icon);
			var light = felt is "cream" or "stone";
			var label = UiKit.Text(item.Label, 26, light ? UiKit.InkStrong : new Color("#fffaf0"), "title", 600);
			if (!light)
			{
				label.AddThemeColorOverride("font_outline_color", new Color(70 / 255f, 32 / 255f, 14 / 255f, 0.8f));
				label.AddThemeConstantOverride("outline_size", 5);
				label.AddThemeColorOverride("font_shadow_color", new Color(70 / 255f, 32 / 255f, 14 / 255f, 0.55f));
				label.AddThemeConstantOverride("shadow_offset_y", 2);
			}
			label.MouseFilter = MouseFilterEnum.Ignore;
			row.AddChild(label);
			if (item.Soon)
			{
				var soon = UiKit.Panel(UiKit.Tag());
				soon.AddChild(UiKit.Text(Words.T("menu.soon"), 13, UiKit.Ink2, "title", 600));
				soon.Position = new Vector2(PlankW - 60, -10);
				soon.RotationDegrees = 8;
				soon.ZIndex = 4;
				soon.MouseFilter = MouseFilterEnum.Ignore;
				AddChild(soon);
			}
			MouseEntered += () =>
			{
				if (!Off) Audio.Sound.Me?.Sfx("uiHover");
			};
			Pressed += () =>
			{
				if (Off) return;
				Audio.Sound.Me?.Sfx("uiClick");
				_item.Go?.Invoke();
			};
		}

		static Control IconOf(string name)
		{
			if (name == "heads")
			{
				// Three Driftling heads in a little heap.
				var c = new Control { CustomMinimumSize = new Vector2(42, 42), MouseFilter = MouseFilterEnum.Ignore };
				foreach (var (x, y) in new[] { (-1f, 12f), (16f, 12f), (7f, 0f) })
					c.AddChild(new TextureRect { Texture = UiKit.Sprite("head_home", 25f / 256f), Position = new Vector2(x, y), MouseFilter = MouseFilterEnum.Ignore });
				return c;
			}
			var size = name == "head" ? 38 : 42;
			return new TextureRect
			{
				Texture = UiKit.Sprite(name == "head" ? "head_home" : $"icon_{name}", size / 256f),
				CustomMinimumSize = new Vector2(size, size),
				ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize,
				StretchMode = TextureRect.StretchModeEnum.KeepAspectCentered,
				MouseFilter = MouseFilterEnum.Ignore,
				PivotOffset = new Vector2(size / 2f, size / 2f),
			};
		}

		/** How far off the post's line it sits (and, forked, which side). */
		public float Dx(bool fork) => fork ? (_left ? -134 : 142) : (_left ? -6 : 6);

		float Tilt => _i % 4 == 2 ? 1.6f : _i % 4 == 3 ? -1.8f : _left ? -1 : 0.8f;

		public void Settle()
		{
			Position = Home;
			RotationDegrees = Tilt;
		}

		public override void _Process(double delta)
		{
			// Under the pointer or the focus: it swings a little toward where it points, and glows.
			var on = !Off && (IsHovered() || HasFocus());
			var k = 1 - MathF.Exp(-(float)delta * 14);
			_hover += ((on ? 1 : 0) - _hover) * k;
			var still = Ui.Settings.Current.Access.ReduceMotion;
			var glow = _item.Id == "play" && !still ? 0.5f + 0.5f * MathF.Sin(Time.GetTicksMsec() / 1000f * MathF.PI / 2.6f) : 0;
			Position = Home + new Vector2((_left ? -6 : 6) * _hover, 0);
			RotationDegrees = Tilt + ((_left ? 2 : -2) - Tilt) * _hover;
			_icon.RotationDegrees = -8 * _hover;
			var lift = 1 + 0.12f * _hover + 0.06f * glow;
			Modulate = new Color(lift, lift * 0.98f, lift * 0.9f);
		}
	}

	/** The two nails. */
	sealed partial class Nails : Control
	{
		public override void _Draw()
		{
			foreach (var y in new[] { 4f, Size.Y - 4 })
			{
				DrawCircle(new Vector2(4, y), 3.6f, new Color("#4a3b33"));
				DrawCircle(new Vector2(3.6f, y - 0.6f), 1.5f, new Color("#a08f86"));
			}
		}
	}
}
