using System;
using System.Collections.Generic;
using System.Linq;
using Driftlings.Ui;
using Godot;

namespace Driftlings.Galaxy;

/**
 * The galaxy's felt tags (apps/game/src/v2/galaxy/tags.ts): the world names (and the mystery's
 * "???"), each hanging over what it names, tied to it by a rope, so it never floats in the sky on
 * its own. At any window size a tag stays whole on screen and clear of the HUD and of the other
 * tags, and keeps off the islands where it can: it takes the spot nearest its place just above where
 * its rope is tied (or below its thing, when that's better), weighing how far it moved, how much
 * island it hides, and whether its rope would cross another rope or run under another tag. A tag
 * whose thing is off screen or behind the HUD is put away.
 */
public sealed partial class Tags
{
	/** Where a tag's rope is tied: on top of the thing it names (`below` false), or under it. */
	public delegate Vector3 Tie(bool below);

	/** An island's box on screen, and the tag of the world it belongs to (null: scenery). */
	public record struct Isle(Rect2 Box, Control? Owner);

	sealed class Tag
	{
		public Control El = null!;
		public Control Rope = null!;
		public Tie Tie = null!;
		public float X, Y;
		public bool Low;
		public float Hw => El.Size.X / 2;
		public float H => El.Size.Y;
	}

	/** How far tags keep from the screen's edges, the HUD and each other (px). */
	const float Gap = 8;
	/** How far into the open sky a rope's tie must be for its tag to show (px). */
	const float OpenBy = 24;
	/** How far a tag hangs above (or below) where its rope is tied, at the least (px). */
	public const float Lift = 18;
	/** How much a tag prefers hanging above its thing, and how much better the other side must be to change (px). */
	const float Prefer = 24, Sway = 12;
	/** What a tangle costs (px of moving instead): a rope crossing another, or running under a tag. */
	const float Tangle = 160;
	/** What covering islands costs (px of moving instead), per tag's worth of island hidden. */
	const float Cover = 260;
	/** What a rope costs for each island of another world it runs across (it would seem tied there). */
	const float Across = 60;

	readonly List<Tag> _tags = [];
	readonly Control _layer;
	readonly Func<IEnumerable<Rect2>> _keepOut;
	(Vector2 size, Vector2[] ties, ulong at)? _laidFor;

	public Tags(Control layer, Func<IEnumerable<Rect2>> keepOut)
	{
		_layer = layer;
		_keepOut = keepOut;
	}

	public void Add(Control el, Tie tie)
	{
		// The rope: tiled down from the tag's middle to a glowing bead where it's tied (under every tag).
		var rope = new Control { MouseFilter = Control.MouseFilterEnum.Ignore, Size = new Vector2(5, 10), PivotOffset = new Vector2(2.5f, 0) };
		var strand = new TextureRect { Texture = UiKit.Sprite("rope", 5f / 31f), StretchMode = TextureRect.StretchModeEnum.Tile, MouseFilter = Control.MouseFilterEnum.Ignore };
		strand.SetAnchorsPreset(Control.LayoutPreset.FullRect);
		rope.AddChild(strand);
		var bead = new Bead { MouseFilter = Control.MouseFilterEnum.Ignore, Size = new Vector2(10, 10), Position = new Vector2(-2.5f, -5) };
		bead.SetAnchorsPreset(Control.LayoutPreset.BottomLeft, true);
		bead.OffsetLeft = -2.5f;
		bead.OffsetRight = 7.5f;
		bead.OffsetTop = -5;
		bead.OffsetBottom = 5;
		rope.AddChild(bead);
		_layer.AddChild(rope);
		_layer.MoveChild(rope, 0);
		_layer.AddChild(el);
		_tags.Add(new Tag { El = el, Rope = rope, Tie = tie });
		_laidFor = null;
	}

	/** A tag's size on screen. */
	public Vector2 SizeOf(Control el) => _tags.Find(t => t.El == el)?.El.Size ?? Vector2.Zero;

	/** Lay again next frame (the window or a tag's words changed). */
	public void Measure() => _laidFor = null;

	static Rect2 BoxOf(Tag t, float x, float y) => new(x - t.Hw, y - t.H, t.Hw * 2, t.H);
	static bool Meets(Rect2 a, Rect2 o) => a.Position.X < o.End.X + Gap && a.End.X > o.Position.X - Gap && a.Position.Y < o.End.Y + Gap && a.End.Y > o.Position.Y - Gap;
	static float Overlap(Rect2 a, Rect2 o) => MathF.Max(0, MathF.Min(a.End.X, o.End.X) - MathF.Max(a.Position.X, o.Position.X)) * MathF.Max(0, MathF.Min(a.End.Y, o.End.Y) - MathF.Max(a.Position.Y, o.Position.Y));

	/** A rope's run on screen, from a tag's middle to where it's tied. */
	record struct Run(float X0, float Y0, float X1, float Y1);

	static bool Crosses(Run a, Run b)
	{
		static float Side(float px, float py, Run r) => MathF.Sign((r.X1 - r.X0) * (py - r.Y0) - (r.Y1 - r.Y0) * (px - r.X0));
		return Side(a.X0, a.Y0, b) != Side(a.X1, a.Y1, b) && Side(b.X0, b.Y0, a) != Side(b.X1, b.Y1, a);
	}

	/** Whether a run passes under a box (where another tag would hide it, and seem tied to that tag). */
	static bool Under(Run r, Rect2 o)
	{
		float l = o.Position.X, t = o.Position.Y, rr = o.End.X, b = o.End.Y;
		if (r.X1 > l && r.X1 < rr && r.Y1 > t && r.Y1 < b) return true;
		return Crosses(r, new(l, t, rr, t)) || Crosses(r, new(rr, t, rr, b)) || Crosses(r, new(rr, b, l, b)) || Crosses(r, new(l, b, l, t));
	}

	record struct Spot(float X, float Y, float D, float Cover);

	/**
	 * The spots near where a tag wants its bottom-centre (x0, y0), nearest first: on screen and clear
	 * of everything in `hard` (the HUD, the tags already placed), each with how much of the `soft`
	 * boxes (the islands) it would hide. Searched a few steps deep: from a spot in the way of
	 * something, the tag tries just past each side of it, and from a spot over islands, just past
	 * each side of the island it hides most, and so on.
	 */
	static List<Spot> Spots(Tag t, float x0, float y0, List<Rect2> hard, List<Rect2> soft, float W, float H)
	{
		float Cx(float x) => MathF.Min(MathF.Max(x, t.Hw + Gap), W - t.Hw - Gap);
		float Cy(float y) => MathF.Min(MathF.Max(y, t.H + Gap), H - Gap);
		var start = new Vector2(Cx(x0), Cy(y0));
		var area = 2 * t.Hw * t.H;
		var found = new List<Spot>();
		var frontier = new List<Vector2> { start };
		var seen = new HashSet<(int, int)>();
		Vector2[] Around(Rect2 o, Vector2 p) =>
		[
			new(p.X, Cy(o.End.Y + Gap + t.H)), new(p.X, Cy(o.Position.Y - Gap)), new(Cx(o.Position.X - Gap - t.Hw), p.Y), new(Cx(o.End.X + Gap + t.Hw), p.Y),
		];
		for (var depth = 0; depth < 4 && frontier.Count > 0; depth++)
		{
			var next = new List<Vector2>();
			foreach (var p in frontier)
			{
				var key = ((int)MathF.Round(p.X), (int)MathF.Round(p.Y));
				if (seen.Contains(key) || seen.Count > 200) continue;
				seen.Add(key);
				var box = BoxOf(t, p.X, p.Y);
				var inWay = hard.Where(o => Meets(box, o)).ToList();
				if (inWay.Count > 0)
				{
					foreach (var o in inWay) next.AddRange(Around(o, p));
					continue;
				}
				float cover = 0, mostA = 0;
				Rect2? most = null;
				foreach (var o in soft)
				{
					var a = Overlap(box, o);
					cover += a;
					if (a > mostA)
					{
						mostA = a;
						most = o;
					}
				}
				found.Add(new Spot(p.X, p.Y, (p - new Vector2(x0, y0)).Length(), MathF.Min(cover / area, 2)));
				if (most is { } m && depth < 3) next.AddRange(Around(m, p));
			}
			frontier = next;
		}
		// Nowhere free at all (a tiny window): stay put, on screen.
		if (found.Count == 0) found.Add(new Spot(start.X, start.Y, (start - new Vector2(x0, y0)).Length() + 1e4f, 0));
		found.Sort((a, b) => a.D.CompareTo(b.D));
		return found;
	}

	/** Lay the tags out for this frame, keeping off `isles` (the islands' boxes on screen) where they can. */
	public void Place(Camera3D camera, Func<List<Isle>> isles)
	{
		var size = _layer.GetViewportRect().Size;
		float W = size.X, H = size.Y;
		(Vector2 at, bool behind) Project(Vector3 p) => (camera.UnprojectPosition(p), camera.IsPositionBehind(p));
		var wants = _tags.Select(t => (t, up: Project(t.Tie(false)), down: Project(t.Tie(true)))).ToList();
		var now = Time.GetTicksMsec();
		if (_laidFor is { } was && was.size == size && now - was.at < 500 && wants.Select((w, i) => (w.up.at - was.ties[i]).Abs()).All(d => d.X < 1 && d.Y < 1)) return;
		_laidFor = (size, wants.Select(w => w.up.at).ToArray(), now);
		var hud = _keepOut().Where(r => r.Size.X > 0 && r.Size.Y > 0).ToList();
		// A rope is only tied where it can be seen: on screen, out in the open sky.
		bool Open((Vector2 at, bool behind) p) => !p.behind && p.at.X > OpenBy && p.at.X < W - OpenBy && p.at.Y > OpenBy && p.at.Y < H - OpenBy
			&& !hud.Any(b => b.Grow(OpenBy).HasPoint(p.at));
		var islands = isles();
		var isleBoxes = islands.Select(i => i.Box).ToList();
		var taken = new List<Rect2>(hud);
		var tagBoxes = new List<Rect2>();
		var runs = new List<Run>();
		// Top of the screen first; each placed tag is then in the way of the rest.
		foreach (var (t, up, down) in wants.OrderBy(w => w.up.at.Y))
		{
			var sides = new[] { false, true }.Where(low => Open(low ? down : up)).ToArray();
			if (sides.Length == 0)
			{
				Show(t, false);
				continue;
			}
			var others = islands.Where(i => i.Owner != t.El).Select(i => i.Box).ToList();
			(float x, float y, bool low, float cost)? best = null;
			foreach (var low in sides)
			{
				var tie = (low ? down : up).at;
				var y0 = low ? tie.Y + Lift + t.H : tie.Y - Lift;
				foreach (var s in Spots(t, tie.X, y0, taken, isleBoxes, W, H))
				{
					var cost = s.D + (low ? Prefer : 0) + (low != t.Low ? Sway : 0);
					if (best != null && cost >= best.Value.cost) break;
					cost += s.Cover * Cover;
					if (best != null && cost >= best.Value.cost) continue;
					var run = new Run(s.X, s.Y - t.H / 2, tie.X, tie.Y);
					var box = BoxOf(t, s.X, s.Y);
					var tangles = runs.Count(r => Crosses(run, r) || Under(r, box)) + tagBoxes.Count(o => Under(run, o));
					cost += tangles * Tangle;
					if (best != null && cost >= best.Value.cost) continue;
					cost += others.Count(o => Under(run, o)) * Across;
					if (best == null || cost < best.Value.cost) best = (s.X, s.Y, low, cost);
				}
			}
			(t.X, t.Y, t.Low) = (best!.Value.x, best.Value.y, best.Value.low);
			var tieAt = (t.Low ? down : up).at;
			var placed = BoxOf(t, t.X, t.Y);
			taken.Add(placed);
			tagBoxes.Add(placed);
			runs.Add(new Run(t.X, t.Y - t.H / 2, tieAt.X, tieAt.Y));
			Show(t, true);
			t.El.Position = new Vector2(t.X - t.Hw, t.Y - t.H);
			// The rope, from the tag's middle (the felt hides that end) to where it's tied.
			float sx = t.X, sy = t.Y - t.H / 2, dx = tieAt.X - sx, dy = tieAt.Y - sy;
			t.Rope.Position = new Vector2(sx - 2.5f, sy);
			t.Rope.Size = new Vector2(5, MathF.Sqrt(dx * dx + dy * dy));
			t.Rope.Rotation = MathF.Atan2(-dx, dy);
		}
	}

	static void Show(Tag t, bool on)
	{
		t.El.Visible = on;
		t.Rope.Visible = on;
	}

	/** Where the rope is tied: a little glowing bead, like the lanterns' light. */
	sealed partial class Bead : Control
	{
		public override void _Draw()
		{
			var c = Size / 2;
			for (var i = 6; i > 0; i--) DrawCircle(c, 5 + i * 1.2f, new Color(1, 0.79f, 0.35f, 0.07f));
			DrawCircle(c, 5, new Color("#c9821e"));
			DrawCircle(c, 4, new Color("#ffc93c"));
			DrawCircle(c - new Vector2(1.2f, 1.5f), 2, new Color("#fff6d0"));
		}
	}
}
