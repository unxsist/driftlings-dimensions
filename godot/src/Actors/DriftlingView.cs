using System;
using System.Collections.Generic;
using Driftlings.Sim;
using Godot;

namespace Driftlings.Actors;

/** What the renderer needs of one Driftling this frame (from the sim, interpolated: path/pathView.ts). */
public struct ActorPose
{
	public bool Shown;
	public Vector3 Pos;
	/** Radians, 0 = +z. */
	public float Heading;
	/** The sim's state (pathsim LState). */
	public LState State;
	/** Walking speed (Q10 units a tick). */
	public float Speed;
	/** A floater (umbrella) or a climber, and so on: pathsim's FLAG_* bits. */
	public int Flags;
	/** Ticks left on its timer (going in at the home counts it down). */
	public int Timer;
	/** Ticks left on a bomber's fuse (-1: none). */
	public int Fuse;
	/** Planks a builder still has to lay. */
	public int Planks;
	/** Walking up to the lip of a drop that would be the end of it (no umbrella). */
	public bool Fear;
	/** Drifting down from the portal in a bubble. */
	public bool Bubble;
	/** Carrying a prism to a prism spot. */
	public bool Prism;
	/** The sim's tick (the waiting crowd's idles turn on it). */
	public int Tick;
	/** How it meets the world (Footing.Of): its feet are fitted to the ground drawn under it. */
	public Ground Ground;
}

/**
 * The Driftlings as felt plush characters (apps/game/src/v2/actors/simDriftlings.ts): positions
 * from the sim, the yaw eased toward its heading, a clip per state with the walk's rate tied to
 * the stride so the feet stay planted, the tools of the work in hand (shovel, pickaxe, umbrella),
 * the kit that says what each can do (an umbrella furled on the back, a rope coil, a stack of
 * planks, a sparking fuse, a signpost held up), the newer skills' gear (Gear: a kite, a prism, a
 * raft, the bomb, the wisp's jar) and the rune warp's sink-and-rise, each world's outfit
 * (Wardrobe), and the whisk-up into the home's door. Feet go on the ground as drawn (Footing), with
 * a soft pool of shade under each one (ContactShadows).
 */
public partial class DriftlingView : Node3D
{
	/** Half the distance the feet cover per walk cycle (STRIDE_BY_MODEL.driftling). */
	const float Stride = 0.21f;
	const float Q = 1024;

	sealed class Actor
	{
		public Node3D Root = null!;
		public AnimationPlayer Player = null!;
		public string Clip = "";
		public float Yaw;
		public bool Shown;
		public float Scale = 1;
		public Vector3? ExitFrom;
		public float PickedUntil;
		public float LandUntil;
		public float LandAt = -9;
		public float Fear;
		/** Falling where the ground fell away under it (a digger breaking into the cave below). */
		public bool Dropping;
		public Node3D Shovel = null!, Pickaxe = null!, Umbrella = null!;
		public Node3D UmbrellaBack = null!, Rope = null!, Sign = null!, Lantern = null!;
		public MeshInstance3D[] Planks = [];
		public MeshInstance3D Bubble = null!;
		public GearSet Gear = null!;
		/** Its bones' attachments, by bone. */
		public readonly Dictionary<string, Node3D> Bones = [];
	}

	/** The newer skills' gear, hung on each actor. */
	Gear _gear = null!;
	/** Feet on the ground as drawn (set its Probe for the island; without one they go where they're put). */
	public readonly Footing Footing = new();
	/** The soft shade under each one (null: `--shadows 0`). */
	ContactShadows? _shadows;
	/** Captures: `--footing 0` puts them where the sim's lines are, to compare. */
	static readonly bool Fits = Main.Args.GetValueOrDefault("footing") != "0";
	/** The world's outfit (null: the Meadow's go without). */
	Wardrobe? _wardrobe;
	string? _world;
	/** The outfit lamps that spill real light (the first few actors). */
	readonly List<OmniLight3D?> _lamps = [];
	int _lampCount;
	/** Where the camera is (a flown kite turns to face it). */
	public Vector3? Eye;

	PackedScene _scene = null!;
	readonly List<Actor> _actors = [];
	readonly Dictionary<string, Material> _felt = [];
	/** The home's door: those who make it are whisked up into it. */
	public Vector3? ExitHub;
	/** A touch bigger when the camera is far out, so they stay easy to spot. */
	public float ZoomScale = 1;
	/** The hover ring under the Driftling the pointer is on (-1: none). */
	public int Hovered = -1;
	/** The ring's colour (the skill in hand's; red when the click won't work) and size (bigger in high contrast). */
	public Color RingColour = RingIdle;
	public float RingSize = 1;
	/** The ring with no skill in hand. */
	public static readonly Color RingIdle = new("#fff4c8");
	Color _ringShown = RingIdle;
	MeshInstance3D _ring = null!;
	/** Reduced motion: no swinging or wobbling. */
	public bool Still;
	Node3D? _shovel, _pickaxe, _umbrella, _rope, _lantern;
	Material _bubbleMat = null!;
	/** The tools resized for the hand: patterns copied per Driftling, never in the scene themselves. */
	readonly List<Node3D> _patterns = [];

	/** Free the patterns (nothing else would: they're not in the scene, and outliving the engine crashes it). */
	public override void _ExitTree()
	{
		foreach (var p in _patterns) if (IsInstanceValid(p)) p.Free();
		_patterns.Clear();
		foreach (var p in _gear.Patterns) if (IsInstanceValid(p)) p.Free();
		_gear.Patterns.Clear();
	}

	/**
	 * The view, with every Driftling the level will release built ahead (one built mid-play is a
	 * hitch), dressed for `world`; `lamps`: how many outfit lamps spill real light; `prisms`: the
	 * level gives prisms to carry.
	 */
	public static DriftlingView Create(Node parent, int count, string? world = null, int lamps = 4, bool prisms = false)
	{
		var v = new DriftlingView { Name = "Driftlings", _world = world, _lampCount = lamps };
		v._gear = new Gear(prisms);
		if (Wardrobe.Worn(world)) v._wardrobe = new Wardrobe();
		v._scene = GD.Load<PackedScene>("res://assets/models/driftling.glb");
		var ringMat = new StandardMaterial3D { ShadingMode = BaseMaterial3D.ShadingModeEnum.Unshaded, AlbedoColor = new Color(RingIdle, 0.85f), Transparency = BaseMaterial3D.TransparencyEnum.Alpha, NoDepthTest = false, EmissionEnabled = true, Emission = RingIdle * 0.8f };
		v._ring = new MeshInstance3D { Mesh = new TorusMesh { InnerRadius = 0.36f, OuterRadius = 0.44f, Rings = 32, RingSegments = 6 }, MaterialOverride = ringMat, Visible = false, CastShadow = GeometryInstance3D.ShadowCastingSetting.Off };
		v._ring.Scale = new Vector3(1, 0.15f, 1);
		v.AddChild(v._ring);
		v._bubbleMat = new ShaderMaterial { Shader = GD.Load<Shader>("res://shaders/fx/bubble.gdshader") };
		v.LoadTools();
		if (ContactShadows.Enabled) v.AddChild(v._shadows = new ContactShadows(Math.Max(1, count)));
		parent.AddChild(v);
		if (count > 0) v.ActorAt(count - 1);
		return v;
	}

	/**
	 * The tools from the items kit (props_items.py): the ribboned pickaxe, the shovel, the patched
	 * umbrella, the rope coil and the hand lantern, each sized to the old tool it replaces.
	 */
	void LoadTools()
	{
		Node3D? Fit(Node3D? next, Node3D? old, float extra = 1)
		{
			if (next == null) return old;
			var s = old != null ? Size(old) / MathF.Max(1e-3f, Size(next)) : 1;
			next = (Node3D)next.Duplicate();
			next.Scale *= s * extra;
			_patterns.Add(next);
			return next;
		}
		var tools = World.Kits.Load("tools");
		var items = World.Kits.Load("items");
		var umbrella = World.Kits.Load("umbrella");
		_shovel = Fit(items.GetValueOrDefault("shovel"), tools.GetValueOrDefault("shovel"));
		_pickaxe = Fit(items.GetValueOrDefault("pickaxe"), tools.GetValueOrDefault("mallet"));
		// (The patched umbrella's crook handle makes it long for its canopy: a touch bigger.)
		_umbrella = Fit(items.GetValueOrDefault("umbrella"), umbrella.GetValueOrDefault("umbrella"), 1.3f);
		_rope = items.GetValueOrDefault("rope_coil");
		_lantern = items.GetValueOrDefault("hand_lantern");
	}

	/** A part's biggest extent. */
	static float Size(Node3D n)
	{
		var lo = new Vector3(float.MaxValue, float.MaxValue, float.MaxValue);
		var hi = -lo;
		foreach (var (mesh, local, _) in World.Kits.MeshesOf(n))
		{
			var b = n.Transform * local * mesh.GetAabb();
			lo = lo.Min(b.Position);
			hi = hi.Max(b.End);
		}
		var d = hi - lo;
		return MathF.Max(d.X, MathF.Max(d.Y, d.Z));
	}

	Material Felt(StandardMaterial3D src)
	{
		var key = src.ResourceName;
		if (_felt.TryGetValue(key, out var m)) return m;
		if (!key.StartsWith("felt") && key != "thread") return _felt[key] = src;
		var f = new ShaderMaterial { Shader = GD.Load<Shader>("res://shaders/felt.gdshader") };
		f.SetShaderParameter("tint", src.AlbedoColor);
		return _felt[key] = f;
	}

	/** Plain felt-ish cloth in a colour (the kit's planks, the signpost): shared, one per colour. */
	readonly Dictionary<string, StandardMaterial3D> Cloth = [];
	StandardMaterial3D ClothOf(string hex) =>
		Cloth.TryGetValue(hex, out var m) ? m : Cloth[hex] = new StandardMaterial3D { AlbedoColor = new Color(hex), Roughness = 0.95f };

	void Restyle(Node n)
	{
		if (n is MeshInstance3D mi && mi.Mesh != null)
		{
			mi.CastShadow = GeometryInstance3D.ShadowCastingSetting.On;
			for (var s = 0; s < mi.Mesh.GetSurfaceCount(); s++)
				if (mi.Mesh.SurfaceGetMaterial(s) is StandardMaterial3D sm) mi.SetSurfaceOverrideMaterial(s, Felt(sm));
		}
		foreach (var c in n.GetChildren()) Restyle(c);
	}

	static MeshInstance3D Part(Mesh mesh, Material mat, Vector3 at, Vector3? rot = null) =>
		new() { Mesh = mesh, MaterialOverride = mat, Position = at, Rotation = rot ?? Vector3.Zero, CastShadow = GeometryInstance3D.ShadowCastingSetting.On };

	/** A Driftling of the same felt that isn't in play (a friend round the title island's fire), with its clips. */
	public (Node3D root, AnimationPlayer player) Spare()
	{
		var root = _scene.Instantiate<Node3D>();
		Restyle(root);
		var player = root.FindChild("AnimationPlayer", true, false) as AnimationPlayer ?? new AnimationPlayer();
		foreach (var name in player.GetAnimationList())
			player.GetAnimation(name).LoopMode = name is "idle" or "walk" ? Animation.LoopModeEnum.Linear : Animation.LoopModeEnum.None;
		if (_wardrobe != null) OnActorLayer(root);
		return (root, player);
	}

	Actor ActorAt(int i)
	{
		while (_actors.Count <= i)
		{
			var root = _scene.Instantiate<Node3D>();
			Restyle(root);
			var player = root.FindChild("AnimationPlayer", true, false) as AnimationPlayer ?? new AnimationPlayer();
			foreach (var name in player.GetAnimationList())
			{
				var a = player.GetAnimation(name);
				a.LoopMode = name is "land" or "cheer" or "poof" or "shrug" or "wave" ? Animation.LoopModeEnum.None : Animation.LoopModeEnum.Linear;
			}
			root.Visible = false;
			AddChild(root);
			var actor = new Actor { Root = root, Player = player };
			Equip(actor);
			if (_wardrobe != null) OnActorLayer(root);
			Play(actor, "walk", 0);
			_actors.Add(actor);
		}
		return _actors[i];
	}

	/**
	 * The render layer the Driftlings are drawn on, which their outfits' lamps leave out: point-blank,
	 * a lamp would blow out its own wearer's helmet (Godot's falloff isn't capped close up, as
	 * three's is). Their light still falls on the ground round them.
	 */
	public const uint ActorLayer = 1u << 1;

	static void OnActorLayer(Node n)
	{
		if (n is GeometryInstance3D g) g.Layers = ActorLayer;
		foreach (var c in n.GetChildren()) OnActorLayer(c);
	}

	/** The attachment that follows one of an actor's bones (made the first time it's asked for; the root without the bone). */
	static Node3D Bone(Actor a, Skeleton3D? sk, string name)
	{
		if (a.Bones.TryGetValue(name, out var had)) return had;
		Node3D at = a.Root;
		if (sk != null && sk.FindBone(name) >= 0)
		{
			var bone = new BoneAttachment3D { Name = $"at_{name}", BoneName = name };
			sk.AddChild(bone);
			at = bone;
		}
		return a.Bones[name] = at;
	}

	/** The tools on the hand's prop bone, the kit on the back, the gear, the world's outfit. */
	void Equip(Actor a)
	{
		var sk = a.Root.FindChild("Skeleton3D", true, false) as Skeleton3D;
		var hand = Bone(a, sk, "prop");
		a.Gear = _gear.Dress(a.Root, sk, Bone(a, sk, "chest"), hand);
		if (_wardrobe != null) _lamps.Add(_wardrobe.Dress(_world, b => Bone(a, sk, b), _actors.Count < _lampCount));
		Node3D Copy(Node3D? proto, Node3D parent)
		{
			var n = proto != null ? (Node3D)proto.Duplicate() : new Node3D();
			n.Visible = false;
			parent.AddChild(n);
			return n;
		}
		a.Shovel = Copy(_shovel, hand);
		a.Pickaxe = Copy(_pickaxe, hand);
		a.Umbrella = Copy(_umbrella, hand);
		// Floater: the umbrella, furled and strapped across the back.
		a.UmbrellaBack = Copy(_umbrella, a.Root);
		a.UmbrellaBack.Scale = new Vector3(0.32f, 0.62f, 0.32f);
		a.UmbrellaBack.Position = new Vector3(0.05f, 0.36f, -0.2f);
		a.UmbrellaBack.Rotation = new Vector3(0, 0, 0.55f);
		// Climber: a coil of rope (with its hook) over the shoulder.
		a.Rope = Copy(_rope, a.Root);
		a.Rope.Scale = Vector3.One * 0.55f;
		a.Rope.Position = new Vector3(-0.1f, 0.72f, -0.12f);
		a.Rope.Rotation = new Vector3(0.25f, 0.9f, 0.35f);
		// Builder: a stack of planks on the back that shrinks as they're laid.
		a.Planks = new MeshInstance3D[5];
		for (var k = 0; k < 5; k++)
		{
			var p = Part(PlankMesh, ClothOf(k % 2 == 1 ? "#b07c48" : "#9c6a3e"), new Vector3(0, 0.44f + k * 0.04f, -0.22f), new Vector3(0, k % 2 == 1 ? 0.08f : -0.06f, 0));
			p.Visible = false;
			a.Root.AddChild(p);
			a.Planks[k] = p;
		}
		// Guide: a little arrow board on a pole, held up.
		a.Sign = new Node3D { Visible = false };
		a.Sign.AddChild(Part(new CylinderMesh { TopRadius = 0.012f, BottomRadius = 0.012f, Height = 0.5f, RadialSegments = 6 }, ClothOf("#6b4526"), new Vector3(0, 0.2f, 0)));
		a.Sign.AddChild(Part(new BoxMesh { Size = new Vector3(0.26f, 0.1f, 0.02f) }, ClothOf("#f3e6cf"), new Vector3(0.06f, 0.42f, 0)));
		a.Sign.AddChild(Part(new CylinderMesh { TopRadius = 0, BottomRadius = 0.07f, Height = 0.08f, RadialSegments = 3 }, ClothOf("#b58be0"), new Vector3(0.22f, 0.42f, 0), new Vector3(0, 0, -MathF.PI / 2)));
		hand.AddChild(a.Sign);
		// Lantern bearer: the kit's paper lantern on a crooked stick, over the shoulder.
		a.Lantern = Copy(_lantern, a.Root);
		a.Lantern.Scale = Vector3.One * 1.25f;
		a.Lantern.Position = new Vector3(0.16f, 0.62f, -0.05f);
		a.Lantern.Rotation = new Vector3(0, MathF.PI / 2, -0.28f);
		// Arriving: a soap bubble round it until it touches down.
		a.Bubble = new MeshInstance3D { Mesh = BubbleMesh, MaterialOverride = _bubbleMat, Visible = false, CastShadow = GeometryInstance3D.ShadowCastingSetting.Off };
		AddChild(a.Bubble);
	}

	// (Not static: Godot resources held past the engine's shutdown crash the exported build.)
	readonly BoxMesh PlankMesh = new() { Size = new Vector3(0.34f, 0.035f, 0.12f) };
	readonly SphereMesh BubbleMesh = new() { Radius = 0.62f, Height = 1.24f, RadialSegments = 24, Rings = 16 };

	void Play(Actor a, string name, float fade)
	{
		if (a.Clip == name || !a.Player.HasAnimation(name)) return;
		a.Player.Play(name, fade);
		a.Clip = name;
	}

	/** Given a skill: a quick happy wave (while it's walking along). */
	public void Picked(int i, float now)
	{
		if (i >= _actors.Count) return;
		var a = _actors[i];
		a.PickedUntil = now + 0.7f;
		if (a.Clip == "wave") a.Player.Seek(0, true);
	}

	/** Down off a fall: a landing, with a squash. */
	public void Landed(int i, float now)
	{
		if (i >= _actors.Count) return;
		var a = _actors[i];
		a.LandUntil = now + 0.45f;
		a.LandAt = now;
		Play(a, "land", 0.08f);
	}

	/** Hide everyone (a restart, a rewind): their footing starts afresh, and the island's dug shafts go with it. */
	public void Reset()
	{
		foreach (var a in _actors)
		{
			a.Root.Visible = false;
			a.Bubble.Visible = false;
			a.Shown = false;
			a.ExitFrom = null;
			a.Scale = 1;
			a.LandUntil = 0;
			a.LandAt = -9;
			a.Dropping = false;
		}
		Footing.Reset();
		Footing.Probe?.Reset();
	}

	/** A Driftling with all its gear out, the bubble and the hover ring, for the warm-up (the same materials as in play). */
	public IEnumerable<Node3D> WarmModels()
	{
		var a = ActorAt(0);
		var root = (Node3D)a.Root.Duplicate();
		root.Visible = true;
		foreach (var n in root.FindChildren("*", "Node3D", true, false)) ((Node3D)n).Visible = true;
		if (root.FindChild("AnimationPlayer", true, false) is AnimationPlayer player && player.HasAnimation("walk")) player.Play("walk");
		yield return root;
		yield return new MeshInstance3D { Mesh = BubbleMesh, MaterialOverride = _bubbleMat };
		var ring = (Node3D)_ring.Duplicate();
		ring.Visible = true;
		yield return ring;
		// A pool of shade (the crowd's draws nothing until the first one is out).
		if (_shadows != null)
		{
			var pool = new ContactShadows(1);
			pool.Begin();
			pool.Put(0, 0, 0, 0, 1);
			pool.End();
			yield return pool;
		}
	}

	public Vector3? PositionOf(int i) => i >= 0 && i < _actors.Count && _actors[i].Shown ? _actors[i].Root.Position : null;

	public void Update(IReadOnlyList<ActorPose> poses, float now, float dt, float speedMul)
	{
		_wardrobe?.Update(_world, _lamps, now, Still);
		_gear.Frame(now, Still);
		_shadows?.Begin();
		for (var i = 0; i < poses.Count; i++)
		{
			var p = poses[i];
			var a = ActorAt(i);
			if (!p.Shown || p.State is LState.Dead or LState.Saved)
			{
				a.Root.Visible = false;
				a.Bubble.Visible = false;
				a.Shown = false;
				a.Gear.Reach.Active = false;
				Footing.Lift(i);
				continue;
			}
			if (!a.Shown) a.Yaw = p.Heading;
			a.Shown = true;
			a.Root.Visible = true;
			var d = p.Heading - a.Yaw;
			d = MathF.Atan2(MathF.Sin(d), MathF.Cos(d));
			a.Yaw += d * (1 - MathF.Exp(-dt * 10));
			// Feet on the ground drawn under it, body out of the rock (Footing).
			var pos = p.Pos;
			var ground = Fits ? p.Ground : Ground.Air;
			Footing.Fit(i, ref pos, a.Yaw, ground, dt, Still, out var pitch, out var duck);
			var feet = pos;
			if (Tools.FootAudit.On && Footing.Probe is { } audited && p.State is not (LState.Arrive or LState.Exiting or LState.Warp)) Tools.FootAudit.Sample(audited, p.State, p.Ground, feet);
			// Where the ground fell away under it (a digger breaking through into the cave below): it
			// falls, shovel away, and lands with a squash.
			var dropping = Footing.Dropping(i);
			if (a.Dropping && !dropping) a.LandAt = now;
			a.Dropping = dropping;
			var floater = (p.Flags & PathSim.FLAG_FLOATER) != 0;
			var clip = p.State switch
			{
				LState.Arrive or LState.Fall or LState.Bounce => "fall",
				LState.Float or LState.Lift or LState.Glide or LState.Soar => "float",
				LState.Climb => "climb",
				LState.Build => "build",
				LState.Bash => "bash",
				LState.Dig => "dig",
				LState.Guide => "wave",
				LState.Exiting => "cheer",
				// Coral Cove: waiting for the tide (looking about, the odd yawn), bobbing back on the
				// water with its arms up, and paddling a raft.
				LState.Wait => (i + p.Tick / 240) % 4 == 0 ? "idle_look" : (i + p.Tick / 420) % 7 == 3 ? "idle_yawn" : "idle",
				LState.Wash => "float",
				LState.Paddle => "dig",
				_ => "walk",
			};
			// Over the ground to the foot of the face (and on from its top): walking, not climbing.
			if (p.State == LState.Climb && Fits && Footing.OnFoot(pos)) clip = "walk";
			if (a.Dropping) clip = "fall";
			if (clip == "walk" && now < a.LandUntil) clip = "land";
			if (clip == "walk" && now < a.PickedUntil) clip = "wave";
			Play(a, clip, clip == "fall" ? 0.12f : 0.25f);
			// The wave loops while a guide stands, once when it's given a skill.
			if (clip == "wave" && p.State == LState.Guide && !a.Player.IsPlaying()) a.Player.Play("wave");
			a.Player.SpeedScale = clip == "walk" ? p.Speed * 60 / Q / Stride * 0.5f * speedMul : speedMul;

			var basis = new Basis(Vector3.Up, a.Yaw);
			// A little lean toward the slope's own upright.
			if (pitch != 0) basis *= new Basis(Vector3.Right, -pitch);
			// Under an umbrella or a kite: a gentle swing on the way.
			if (!Still && clip == "float" && p.State != LState.Wash)
			{
				var sw = MathF.Sin(now * 1.7f + i * 2.1f);
				pos += new Vector3(MathF.Cos(a.Yaw), 0, -MathF.Sin(a.Yaw)) * sw * 0.07f;
				basis *= new Basis(Vector3.Back, -sw * 0.09f);
			}
			// At the lip of a deadly drop: a nervous side-to-side wobble.
			a.Fear += ((p.Fear ? 1 : 0) - a.Fear) * MathF.Min(1, dt * 6);
			if (a.Fear > 0.01f && !Still) basis *= new Basis(Vector3.Back, MathF.Sin(now * 19 + i) * 0.14f * a.Fear);
			// On the water: bobbing on the swell (a raft rocks itself: Gear).
			if (p.State is LState.Wash or LState.Paddle && !Still)
			{
				pos.Y += MathF.Sin(now * 2.4f + i * 1.3f) * (p.State == LState.Wash ? 0.05f : 0.025f);
				if (p.State == LState.Wash) basis *= new Basis(Vector3.Back, MathF.Sin(now * 1.9f + i) * 0.18f);
			}
			// Off a fall: a quick squash on landing, and back (ducking under rock: squashed already).
			var squash = duck;
			var since = now - a.LandAt;
			if (!Still && since >= 0 && since < 0.4f)
			{
				var k = since / 0.4f;
				squash *= 1 - 0.2f * MathF.Cos(k * MathF.PI * 1.5f) * (1 - k) * (1 - k);
			}

			// The tools of the work in hand, and the kit that says what it can do.
			var wisp = (p.Flags & PathSim.FLAG_WISP) != 0;
			a.Shovel.Visible = p.State == LState.Dig && !a.Dropping;
			a.Pickaxe.Visible = p.State == LState.Bash;
			// (A wisp-carrier rising up a lift holds up its jar instead: the wisp lifts it.)
			a.Umbrella.Visible = clip == "float" && p.State is not (LState.Soar or LState.Wash) && !(wisp && p.State == LState.Lift && !floater);
			a.UmbrellaBack.Visible = floater && !a.Umbrella.Visible;
			a.Rope.Visible = (p.Flags & PathSim.FLAG_CLIMBER) != 0;
			a.Lantern.Visible = (p.Flags & PathSim.FLAG_LANTERN) != 0;
			var planksLeft = p.State == LState.Build ? p.Planks : 0;
			for (var k = 0; k < a.Planks.Length; k++) a.Planks[k].Visible = k < planksLeft;
			a.Sign.Visible = p.State == LState.Guide;
			// The bomb and the wisp's jar: in hand, unless it's busy with something else.
			var handFree = !a.Shovel.Visible && !a.Pickaxe.Visible && !a.Umbrella.Visible && !a.Sign.Visible
				&& p.State is not (LState.Build or LState.Climb or LState.Soar or LState.Paddle or LState.Exiting);
			_gear.Carry(a.Gear, p, handFree, now, i, Still);
			// Arriving: a soap bubble round it until it touches down.
			a.Bubble.Visible = p.Bubble;
			if (p.Bubble)
			{
				a.Bubble.Position = p.Pos + new Vector3(0, 0.5f, 0);
				var wob = 1 + MathF.Sin(now * 5 + i) * 0.03f;
				a.Bubble.Scale = new Vector3(wob, 2 - wob, wob);
			}

			// The newer skills' gear; a warp shrinks it into the rune, spinning, and grows it out of the far one.
			var target = _gear.Show(a.Gear, p, now, i, Still, out var spin);
			if (spin != 0) basis *= new Basis(Vector3.Up, spin);
			if (p.State == LState.Soar)
			{
				var r = a.Gear.Reach;
				r.Eye = Eye;
				r.Now = now;
				r.Index = i;
				r.Still = Still;
			}
			// Home: whisked up in a spiral into the door, shrinking as it goes.
			if (p.State == LState.Exiting && ExitHub is { } hub)
			{
				a.ExitFrom ??= p.Pos;
				var k = 1 - MathF.Max(0, p.Timer / 30f);
				var e = k * k * (3 - 2 * k);
				var swirl = (1 - e) * 0.45f;
				var ang = k * MathF.PI * 5 + i;
				pos = a.ExitFrom.Value.Lerp(hub, e) + new Vector3(MathF.Cos(ang) * swirl, MathF.Sin(k * MathF.PI) * 0.6f, MathF.Sin(ang) * swirl);
				basis = new Basis(Vector3.Up, a.Yaw + now * 14);
				target = MathF.Max(0.05f, 1 - e * 0.95f);
			}
			else a.ExitFrom = null;
			a.Scale += (target - a.Scale) * MathF.Min(1, dt * 12);
			// A bomber in its last second swells and trembles.
			var swell = p.Fuse is >= 0 and < 60 ? 1 + 0.07f * MathF.Abs(MathF.Sin(now * 28)) : 1;
			var size = MathF.Max(0.001f, a.Scale * swell * ZoomScale);
			// Squashed: shorter and a little wider, its volume kept.
			var wide = size / MathF.Sqrt(squash);
			a.Root.Transform = new Transform3D(basis * Basis.FromScale(new Vector3(wide, size * squash, wide)), pos);
			// A pool of shade under it: at its feet on the ground, or on the ground below it in the
			// air (in the water, the rings round it instead: Play/Wading.cs).
			if (_shadows != null && p.State is not (LState.Exiting or LState.Wash or LState.Paddle) && a.Scale > 0.3f)
			{
				var below = ground is not (Ground.Air or Ground.Shaft) ? feet.Y : Footing.Probe?.Floor(feet.X, feet.Y, feet.Z, 0.1f, 7);
				if (below is { } b) _shadows.Put(feet.X, b, feet.Z, feet.Y - b, size);
			}
		}
		_shadows?.End();
		for (var i = poses.Count; i < _actors.Count; i++)
		{
			_actors[i].Root.Visible = false;
			_actors[i].Bubble.Visible = false;
		}
		var hp = PositionOf(Hovered);
		_ring.Visible = hp != null;
		if (hp is { } h)
		{
			_ring.Position = h + new Vector3(0, 0.04f, 0);
			var s = (1 + MathF.Sin(now * 6) * 0.08f) * RingSize;
			_ring.Scale = new Vector3(s, 0.15f, s);
			if (RingColour != _ringShown && _ring.MaterialOverride is StandardMaterial3D m)
			{
				_ringShown = RingColour;
				m.AlbedoColor = new Color(RingColour, 0.85f);
				m.Emission = RingColour * 0.8f;
			}
		}
	}
}
