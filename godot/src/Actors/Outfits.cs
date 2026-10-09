using System;
using System.Collections.Generic;
using Godot;

namespace Driftlings.Actors;

/**
 * What the Driftlings wear in each world (apps/game/src/v2/actors/outfits.ts; tools/blender/outfits.py
 * → outfits.glb, outfits_cove.glb): the Cloud's scarf and flying goggles, the Crystal miner's helmet
 * with its glowing lamp, the Mushroom forest's cap hood and back lantern, the Cove's sun hat and lei.
 * The Meadow's go without.
 *
 * Every part rides a bone of the Driftling's own rig (`hat`, `slot_neck`, `slot_back`): a world's
 * parts on one bone are merged into one mesh, built once and shared by every Driftling, hung on that
 * bone (a draw per bone, no shadow pass). One material (felt, brass, glass and glow told apart per
 * vertex) serves every outfit, so changing worlds never compiles a shader. The first few lamps spill
 * real light (none on the low tier).
 */
public sealed class Wardrobe
{
	/** The parts each world's Driftlings wear. */
	static readonly Dictionary<string, string[]> Outfits = new()
	{
		["cloud"] = ["cloud_scarf", "cloud_goggles"],
		["crystal"] = ["crystal_helmet", "crystal_helmet_lens"],
		["mushroom"] = ["mushroom_hood", "mushroom_lantern", "mushroom_lantern_glass"],
		["cove"] = ["cove_hat", "cove_lei"],
	};

	/** The glow each world's lamp spills: colour, intensity (three's), reach. */
	static readonly Dictionary<string, (string hex, float intensity, float reach)> Lamps = new()
	{
		["crystal"] = ("#ffd49a", 2.4f, 3.2f),
		["mushroom"] = ("#ffa24a", 2.2f, 3),
	};

	/** How each material of the kit is drawn: metalness, roughness, glow, felt (0 … 1). */
	static readonly Dictionary<string, (float metal, float rough, float glow, float felt)> Looks = new()
	{
		["outfit_felt"] = (0, 0.92f, 0, 1),
		["outfit_brass"] = (0.75f, 0.32f, 0, 0),
		["outfit_glass"] = (0, 0.06f, 0.25f, 0),
		["outfit_lamp_glow"] = (0, 0.3f, 3.2f, 0),
		["outfit_lantern_glow"] = (0, 0.6f, 2.8f, 0),
	};

	public readonly ShaderMaterial Material = new() { Shader = GD.Load<Shader>("res://shaders/outfit.gdshader") };
	readonly Dictionary<string, Node3D> _parts = [];
	readonly Dictionary<string, List<(string bone, ArrayMesh mesh)>> _built = [];
	readonly Dictionary<string, (string bone, Vector3 at)> _lamps = [];
	static readonly StringName Flicker = "flicker";

	public Wardrobe()
	{
		foreach (var kit in new[] { "outfits", "outfits_cove" })
			foreach (var (name, part) in World.Kits.Load(kit)) _parts[name] = part;
	}

	public static bool Worn(string? world) => world != null && Outfits.ContainsKey(world);

	/** A part's place on the rig (outfits.py's extras): its bone, the turn that sets it upright there, and its lamp. */
	static (string bone, Quaternion turn, Vector3? light) SlotOf(Node3D part)
	{
		if (!part.HasMeta("extras") || part.GetMeta("extras").AsGodotDictionary() is not { } x) return ("hat", Quaternion.Identity, null);
		var bone = x.TryGetValue("slot", out var s) ? s.AsString() : "hat";
		var turn = Quaternion.Identity;
		if (x.TryGetValue("attach_quaternion", out var q) && q.AsGodotArray() is { Count: 4 } a)
			turn = new Quaternion((float)a[0].AsDouble(), (float)a[1].AsDouble(), (float)a[2].AsDouble(), (float)a[3].AsDouble());
		Vector3? light = x.TryGetValue("light", out var l) && l.AsGodotArray() is { Count: 3 } b ? new Vector3((float)b[0].AsDouble(), (float)b[1].AsDouble(), (float)b[2].AsDouble()) : null;
		return (bone, turn, light);
	}

	/** A world's outfit, a merged mesh per bone it's worn on (built once). */
	List<(string bone, ArrayMesh mesh)> Pieces(string world)
	{
		if (_built.TryGetValue(world, out var had)) return had;
		var byBone = new Dictionary<string, (List<Vector3> pos, List<Vector3> nor, List<Color> col, List<Vector2> uv, List<Vector2> uv2, List<int> idx)>();
		foreach (var name in Outfits[world])
		{
			if (!_parts.TryGetValue(name, out var part)) continue;
			var (bone, turn, light) = SlotOf(part);
			if (light is { } l) _lamps[world] = (bone, new Basis(turn) * l);
			if (!byBone.TryGetValue(bone, out var m)) byBone[bone] = m = ([], [], [], [], [], []);
			foreach (var (mesh, local, _) in World.Kits.MeshesOf(part))
			{
				// Part space → upright in the bone's frame.
				var t = new Transform3D(new Basis(turn), Vector3.Zero) * local;
				var nt = t.Basis.Inverse().Transposed();
				for (var s = 0; s < mesh.GetSurfaceCount(); s++)
				{
					var arrays = mesh.SurfaceGetArrays(s);
					var mat = mesh.SurfaceGetMaterial(s) as StandardMaterial3D;
					var look = mat != null && Looks.TryGetValue(mat.ResourceName, out var lk) ? lk : Looks["outfit_felt"];
					// The part's colour: the material's base × its vertex colour (the felt's dye lives
					// there); glowing glass takes its emissive colour.
					var tone = (look.glow > 1 && mat is { EmissionEnabled: true } ? mat.Emission : mat?.AlbedoColor ?? Colors.White).SrgbToLinear();
					var P = arrays[(int)Mesh.ArrayType.Vertex].AsVector3Array();
					var N = arrays[(int)Mesh.ArrayType.Normal].VariantType == Variant.Type.PackedVector3Array ? arrays[(int)Mesh.ArrayType.Normal].AsVector3Array() : null;
					var C = arrays[(int)Mesh.ArrayType.Color].VariantType == Variant.Type.PackedColorArray ? arrays[(int)Mesh.ArrayType.Color].AsColorArray() : null;
					var I = arrays[(int)Mesh.ArrayType.Index].VariantType == Variant.Type.PackedInt32Array ? arrays[(int)Mesh.ArrayType.Index].AsInt32Array() : null;
					var start = m.pos.Count;
					for (var i = 0; i < P.Length; i++)
					{
						m.pos.Add(t * P[i]);
						m.nor.Add(N != null && i < N.Length ? (nt * N[i]).Normalized() : Vector3.Up);
						var v = C != null && i < C.Length ? C[i] : Colors.White;
						m.col.Add(new Color(tone.R * v.R, tone.G * v.G, tone.B * v.B));
						m.uv.Add(new Vector2(look.metal, look.rough));
						m.uv2.Add(new Vector2(look.glow, look.felt));
					}
					if (I != null) foreach (var k in I) m.idx.Add(start + k);
					else for (var k = 0; k < P.Length; k++) m.idx.Add(start + k);
				}
			}
		}
		var list = new List<(string, ArrayMesh)>();
		foreach (var (bone, m) in byBone)
		{
			if (m.pos.Count == 0) continue;
			var arrays = new Godot.Collections.Array();
			arrays.Resize((int)Mesh.ArrayType.Max);
			arrays[(int)Mesh.ArrayType.Vertex] = m.pos.ToArray();
			arrays[(int)Mesh.ArrayType.Normal] = m.nor.ToArray();
			arrays[(int)Mesh.ArrayType.Color] = m.col.ToArray();
			arrays[(int)Mesh.ArrayType.TexUV] = m.uv.ToArray();
			arrays[(int)Mesh.ArrayType.TexUV2] = m.uv2.ToArray();
			arrays[(int)Mesh.ArrayType.Index] = m.idx.ToArray();
			var mesh = new ArrayMesh();
			mesh.AddSurfaceFromArrays(Mesh.PrimitiveType.Triangles, arrays);
			list.Add((bone, mesh));
		}
		return _built[world] = list;
	}

	/**
	 * Dress a Driftling for a world (nothing for the Meadow): each piece hung on its bone (`bone`
	 * gives the actor's attachment for a bone). `light`: give its lamp a real light too, returned.
	 */
	public OmniLight3D? Dress(string? world, Func<string, Node3D> bone, bool light)
	{
		if (!Worn(world)) return null;
		foreach (var (b, mesh) in Pieces(world!))
			bone(b).AddChild(new MeshInstance3D { Name = "Outfit", Mesh = mesh, MaterialOverride = Material, CastShadow = GeometryInstance3D.ShadowCastingSetting.Off });
		if (!light || !_lamps.TryGetValue(world!, out var spot) || !Lamps.TryGetValue(world!, out var look)) return null;
		// (Not on the Driftlings themselves: DriftlingView.ActorLayer.)
		var lamp = new OmniLight3D { Name = "Lamp", LightColor = new Color(look.hex), LightEnergy = look.intensity / MathF.PI, OmniRange = look.reach, OmniAttenuation = 1.6f, Position = spot.at, LightCullMask = 0xFFFFF & ~DriftlingView.ActorLayer };
		bone(spot.bone).AddChild(lamp);
		return lamp;
	}

	/** Each frame: the lamps breathe a little (still with reduced motion). */
	public void Update(string? world, IReadOnlyList<OmniLight3D?> lamps, float now, bool still)
	{
		Material.SetShaderParameter(Flicker, still ? 0f : 1f);
		if (world == null || !Lamps.TryGetValue(world, out var look)) return;
		for (var k = 0; k < lamps.Count; k++)
			if (lamps[k] is { } l) l.LightEnergy = look.intensity / MathF.PI * (still ? 1 : 1 + MathF.Sin(now * 2.6f + k * 1.7f) * 0.08f);
	}
}
