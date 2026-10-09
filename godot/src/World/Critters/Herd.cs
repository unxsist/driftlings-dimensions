using System;
using Godot;

namespace Driftlings.World.Critters;

/**
 * All of one kind of critter: one MultiMesh (apps/game/src/v2/world/critters/herd.ts). Each instance
 * is written every frame it moves (place, orientation, pose, tint) and the lot goes up in one
 * buffer. The numbers ride in the instance's transform, colour and custom data
 * (shaders/critter.gdshader reads them back).
 *
 * Pose: head pitch (+ nods down) and yaw (+ turns left), wing flap (+ up), legs (+ stretched), tail
 * wag and lift (+ up), aux (wings folded back; ears flopped outward), squash (+ taller).
 */
public partial class Herd : MultiMeshInstance3D
{
	/** Floats per instance in the MultiMesh's buffer: transform (12), colour (4), custom (4). */
	const int Stride = 20;
	public readonly int Count;
	public readonly string Kind;
	readonly float _size;
	readonly float[] _buf;
	/** Where each is (x, y, z, scale), its orientation, poses and tint. */
	readonly float[] _pos, _rot, _a, _b, _tint;
	bool _dirty;

	/** `size`: how much bigger than the kit this kind is drawn (toy-like next to a Driftling). */
	public Herd(Kit.Shape shape, int count, bool shadows, float size = 1)
	{
		Name = $"Critters_{shape.Name}";
		Kind = shape.Name;
		Count = count;
		_size = size;
		_buf = new float[Math.Max(1, count) * Stride];
		_pos = new float[Math.Max(1, count) * 4];
		_rot = new float[Math.Max(1, count) * 4];
		_a = new float[Math.Max(1, count) * 4];
		_b = new float[Math.Max(1, count) * 4];
		_tint = new float[Math.Max(1, count) * 4];
		for (var i = 0; i < count; i++)
		{
			_pos[i * 4 + 1] = -500;
			_rot[i * 4 + 3] = 1;
			for (var k = 0; k < 4; k++) _tint[i * 4 + k] = 1;
		}
		Multimesh = new MultiMesh { TransformFormat = MultiMesh.TransformFormatEnum.Transform3D, UseColors = true, UseCustomData = true, Mesh = shape.Mesh, InstanceCount = count };
		MaterialOverride = Kit.Material;
		CastShadow = shadows ? ShadowCastingSetting.On : ShadowCastingSetting.Off;
		// Instances wander the whole island: never culled as one.
		CustomAabb = new Aabb(new Vector3(-1e4f, -1e4f, -1e4f), new Vector3(2e4f, 2e4f, 2e4f));
		_dirty = true;
		Commit();
	}

	/** Put instance i at (x, y, z), scaled, turned by yaw (about up), pitch (+ nose down) and roll. */
	public void Place(int i, float x, float y, float z, float s, float yaw, float pitch = 0, float roll = 0)
	{
		// three's Euler order "YXZ": yaw, then pitch, then roll.
		var q = new Quaternion(Vector3.Up, yaw) * new Quaternion(Vector3.Right, pitch) * new Quaternion(Vector3.Back, roll);
		PlaceQ(i, x, y, z, s, q);
	}

	/** Put instance i at (x, y, z), scaled and oriented by a quaternion. */
	public void PlaceQ(int i, float x, float y, float z, float s, Quaternion r)
	{
		var o = i * 4;
		_pos[o] = x;
		_pos[o + 1] = y;
		_pos[o + 2] = z;
		_pos[o + 3] = s * _size;
		_rot[o] = r.X;
		_rot[o + 1] = r.Y;
		_rot[o + 2] = r.Z;
		_rot[o + 3] = r.W;
		_dirty = true;
	}

	/** Hide instance i (scaled to nothing). */
	public void Hide(int i)
	{
		_pos[i * 4 + 3] = 0;
		_dirty = true;
	}

	public void Pose(int i, float headPitch, float headYaw, float wing, float legs, float tailWag = 0, float tailLift = 0, float aux = 0, float squash = 0)
	{
		var o = i * 4;
		_a[o] = headPitch;
		_a[o + 1] = headYaw;
		_a[o + 2] = wing;
		_a[o + 3] = legs;
		_b[o] = tailWag;
		_b[o + 1] = tailLift;
		_b[o + 2] = aux;
		_b[o + 3] = squash;
		_dirty = true;
	}

	public void Tint(int i, Color c, float glow = 1)
	{
		var o = i * 4;
		_tint[o] = c.R;
		_tint[o + 1] = c.G;
		_tint[o + 2] = c.B;
		_tint[o + 3] = glow;
		_dirty = true;
	}

	public void Glow(int i, float glow)
	{
		_tint[i * 4 + 3] = glow;
		_dirty = true;
	}

	/** Where instance i is now (null while it's hidden). */
	public Vector3? PositionOf(int i) => _pos[i * 4 + 3] > 0 ? new Vector3(_pos[i * 4], _pos[i * 4 + 1], _pos[i * 4 + 2]) : null;

	/** Send this frame's changes up (one buffer, only if anything changed). */
	public void Commit()
	{
		if (!_dirty || Count == 0) return;
		_dirty = false;
		var b = _buf;
		for (var i = 0; i < Count; i++)
		{
			int o = i * Stride, p = i * 4;
			// Rows of the 3 × 4 transform: the basis columns (scale, q.x, q.y), (q.z, q.w, a.x), (a.y, a.z, a.w); the origin.
			b[o] = _pos[p + 3]; b[o + 1] = _rot[p + 2]; b[o + 2] = _a[p + 1]; b[o + 3] = _pos[p];
			b[o + 4] = _rot[p]; b[o + 5] = _rot[p + 3]; b[o + 6] = _a[p + 2]; b[o + 7] = _pos[p + 1];
			b[o + 8] = _rot[p + 1]; b[o + 9] = _a[p]; b[o + 10] = _a[p + 3]; b[o + 11] = _pos[p + 2];
			b[o + 12] = _tint[p]; b[o + 13] = _tint[p + 1]; b[o + 14] = _tint[p + 2]; b[o + 15] = _tint[p + 3];
			b[o + 16] = _b[p]; b[o + 17] = _b[p + 1]; b[o + 18] = _b[p + 2]; b[o + 19] = _b[p + 3];
		}
		Multimesh.Buffer = b;
	}
}
