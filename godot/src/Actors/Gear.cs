using System;
using System.Collections.Generic;
using Driftlings.Sim;
using Godot;

namespace Driftlings.Actors;

/** One Driftling's gear for the newer skills (all hidden until it's carried). */
public sealed class GearSet
{
	/** The kite strapped on the back (carrying a kite, not flying it). */
	public Node3D KiteBack = null!;
	/** The kite flown on its string while soaring an updraft. */
	public Node3D KiteHand = null!;
	/** A little prism bobbing over the head of one carrying it to a prism spot. */
	public Node3D Prism = null!;
	/** Coral Cove: the raft rolled up on the back, the raft under its feet on the water, the paddle in hand. */
	public Node3D RaftBack = null!, Raft = null!, Paddle = null!;
	/** Reaching up for the kite's string, and the kite flown upright above the hand. */
	public KiteReach Reach = null!;
}

/**
 * The gear of the newer skills (apps/game/src/v2/actors/gear.ts): the kite on a Driftling's back,
 * held aloft on its string while it soars an updraft (the float clip with both arms reaching up),
 * a prism carried over its head on the way to a prism spot, the raft rolled on its back and under
 * its feet on the water with the paddle, and the sink-and-rise of a rune warp. DriftlingView
 * dresses each actor once (`Dress`) and calls `Show` every frame.
 */
public sealed class Gear
{
	/** Share of a warp spent sinking into the near rune, and where it starts rising from the far one (Play/Runes.cs). */
	const float Sink = 0.32f, Rise = 0.68f;

	readonly Node3D? _kite, _kiteBack, _prism, _raft, _raftBack, _paddle;
	/** The patterns (copied per Driftling, never in the scene themselves): freed with the view. */
	public readonly List<Node3D> Patterns = [];

	/** `prisms`: the level gives prisms (only then is the crystal kit loaded for one). */
	public Gear(bool prisms)
	{
		var items = World.Kits.Load("items");
		var raft = World.Kits.Load("raft");
		_kite = items.GetValueOrDefault("kite");
		_kiteBack = items.GetValueOrDefault("kite_back");
		if (prisms && World.Kits.Load("crystal").GetValueOrDefault("prism") is { } prism)
		{
			// A little one, 0.3 tall, that casts no shadow.
			_prism = (Node3D)prism.Duplicate();
			_prism.Scale = Vector3.One * (0.3f / MathF.Max(0.01f, World.Kits.HeightOf(prism)));
			Play.Spots.NoShadows(_prism);
			Patterns.Add(_prism);
		}
		_raft = raft.GetValueOrDefault("raft");
		_raftBack = raft.GetValueOrDefault("raft_back");
		_paddle = raft.GetValueOrDefault("paddle");
	}

	/** Hang this actor's gear on its bones: `chest` and `hand` are its bones' attachments. */
	public GearSet Dress(Node3D root, Skeleton3D? skeleton, Node3D chest, Node3D hand)
	{
		Node3D Add(Node3D? src, Node3D parent, Vector3 at = default)
		{
			var o = src != null ? (Node3D)src.Duplicate() : new Node3D();
			o.Position = at;
			o.Visible = false;
			parent.AddChild(o);
			return o;
		}
		var g = new GearSet
		{
			// On the back: the kit's convention is the chest bone, 0.1 behind it (outfits.py, slot_back).
			KiteBack = Add(_kiteBack, chest, new Vector3(0, -0.005f, -0.1f)),
			KiteHand = Add(_kite, hand),
			Prism = Add(_prism, root, new Vector3(0, 1.24f, 0)),
			RaftBack = Add(_raftBack, chest, new Vector3(0, -0.005f, -0.1f)),
			// The raft's deck is its origin: the Driftling's feet stand on it.
			Raft = Add(_raft, root),
			Paddle = Add(_paddle, hand),
		};
		if (_prism != null) g.Prism.Scale = _prism.Scale;
		g.Reach = new KiteReach { Name = "KiteReach", Active = false, Kite = g.KiteHand };
		skeleton?.AddChild(g.Reach);
		return g;
	}

	/**
	 * Show what it carries and does this frame. Returns how big it should be (a warp shrinks it into
	 * the rune and grows it out of the far one), and how far round it spins while it does.
	 */
	public float Show(GearSet g, in ActorPose p, float now, int i, bool still, out float spin)
	{
		spin = 0;
		var soaring = p.State == LState.Soar;
		g.KiteBack.Visible = (p.Flags & PathSim.FLAG_KITE) != 0 && !soaring;
		g.KiteHand.Visible = soaring;
		g.Reach.Active = soaring;
		var paddling = p.State == LState.Paddle;
		g.RaftBack.Visible = (p.Flags & PathSim.FLAG_RAFT) != 0 && !paddling;
		g.Raft.Visible = paddling;
		// A gentle rock on the swell.
		if (paddling) g.Raft.Rotation = still ? Vector3.Zero : new Vector3(MathF.Sin(now * 2.1f + i) * 0.05f, 0, MathF.Sin(now * 1.6f + i * 2) * 0.06f);
		g.Paddle.Visible = paddling;
		g.Prism.Visible = p.Prism;
		if (p.Prism)
		{
			g.Prism.Position = new Vector3(0, 1.24f + (still ? 0 : MathF.Sin(now * 2.6f + i) * 0.04f), 0);
			g.Prism.Rotation = new Vector3(0, still ? 0.4f : now * 1.4f + i, 0);
		}
		if (p.State != LState.Warp) return 1;
		var k = 1 - p.Timer / (float)PathSim.WARP_TICKS;
		var s = 0f;
		if (k < Sink) s = 1 - Smooth(k / Sink);
		else if (k > Rise) s = Smooth((k - Rise) / (1 - Rise));
		if (!still && s > 0) spin = (1 - s) * (1 - s) * 9;
		return s;
	}

	static float Smooth(float x)
	{
		var t = Math.Clamp(x, 0, 1);
		return t * t * (3 - 2 * t);
	}
}

/**
 * After the clip has posed it (a skeleton modifier, so it runs after the animation): a soaring
 * Driftling reaches up with both arms for the string, and its kite flies upright above its hand,
 * leaning back into the wind and turned to whoever's watching, whatever the arm is doing.
 */
public partial class KiteReach : SkeletonModifier3D
{
	/** The flown kite's size in the world (the kit's is 1.36 tall, string and winder included). */
	const float KiteSize = 1.5f;
	public Node3D Kite = null!;
	/** Where the camera is (null: face along the Driftling). */
	public Vector3? Eye;
	public float Now;
	public int Index;
	public bool Still;
	int _upper = -2, _lower, _upperR, _lowerR, _prop;

	static Quaternion Arc(Vector3 from, Vector3 to)
	{
		var axis = from.Cross(to);
		var dot = Math.Clamp(from.Dot(to), -1, 1);
		return axis.LengthSquared() < 1e-12f ? Quaternion.Identity : new Quaternion(axis.Normalized(), MathF.Acos(dot));
	}

	static readonly Quaternion ReachL = Arc(Vector3.Up, new Vector3(0.42f, 0.9f, 0.12f).Normalized());
	static readonly Quaternion ReachR = Arc(Vector3.Up, new Vector3(-0.42f, 0.9f, 0.12f).Normalized());
	static readonly Quaternion Bend = new(Vector3.Right, 0.35f);

	public override void _ProcessModificationWithDelta(double delta)
	{
		var sk = GetSkeleton();
		if (sk == null) return;
		if (_upper == -2)
		{
			_upper = sk.FindBone("upperarm_L");
			_lower = sk.FindBone("forearm_L");
			_upperR = sk.FindBone("upperarm_R");
			_lowerR = sk.FindBone("forearm_R");
			_prop = sk.FindBone("prop");
		}
		// Bones run along their +Y: each upper arm up and a little out, beside the head.
		if (_upper >= 0) sk.SetBonePoseRotation(_upper, ReachL);
		if (_upperR >= 0) sk.SetBonePoseRotation(_upperR, ReachR);
		if (_lower >= 0) sk.SetBonePoseRotation(_lower, Bend);
		if (_lowerR >= 0) sk.SetBonePoseRotation(_lowerR, Bend);
		if (_prop < 0 || Kite == null) return;
		var hand = sk.GlobalTransform * sk.GetBoneGlobalPose(_prop);
		var root = sk.GlobalTransform;
		// It turns to face whoever's watching (a kite seen edge-on is just a stick).
		var yaw = Eye is { } e ? MathF.Atan2(e.X - hand.Origin.X, e.Z - hand.Origin.Z) : MathF.Atan2(root.Basis.Z.X, root.Basis.Z.Z);
		var sway = Still ? 0 : 1;
		var tilt = new Basis(Vector3.Right, -0.42f + MathF.Sin(Now * 2.3f + Index) * 0.1f * sway) * new Basis(Vector3.Back, MathF.Sin(Now * 1.7f + Index * 2) * 0.12f * sway);
		var size = KiteSize * root.Basis.X.Length();
		var want = new Transform3D(new Basis(Vector3.Up, yaw) * tilt * Basis.FromScale(Vector3.One * size), hand.Origin);
		Kite.Transform = hand.AffineInverse() * want;
	}
}
