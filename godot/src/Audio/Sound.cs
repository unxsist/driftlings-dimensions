using System;
using System.Collections.Generic;
using System.Text.Json;
using Godot;

namespace Driftlings.Audio;

/**
 * The game's sound (apps/game/src/v2/audio.ts and packages/audio's engine), from the bank of the
 * web build's procedural audio rendered offline (scripts/port/audio-bank.mjs → assets/audio): each
 * world's music and ambient bed, crossfaded as the world changes; effects and Driftling voices
 * placed in the world (the camera hears them); stingers in the world's key, ducking the music a
 * moment. Volumes and options come from the settings; the audio keys (mute, volume, music and
 * ambience on and off) work everywhere. Lives as long as the game (an autoload).
 */
public partial class Sound : Node
{
	public static Sound? Me { get; private set; }

	const float Crossfade = 2.6f;
	const int Pool3D = 20, Pool2D = 8, MaxVoices = 5;

	internal sealed class Bank
	{
		public Dictionary<string, string> Music { get; set; } = [];
		public Dictionary<string, string> Ambience { get; set; } = [];
		public Dictionary<string, string[]> Sfx { get; set; } = [];
		public Dictionary<string, string[]> Voice { get; set; } = [];
		public Dictionary<string, string> Stinger { get; set; } = [];
	}

	/** How often each effect may sound (at most `max` at once, `gap` seconds apart). */
	static readonly Dictionary<string, (int max, float gap)> Throttle = new()
	{
		["uiHover"] = (2, 0.04f), ["dig"] = (6, 0.03f), ["bash"] = (6, 0.03f), ["brick"] = (6, 0.03f), ["land"] = (6, 0.03f), ["exitSaved"] = (6, 0.04f),
		["collectGem"] = (4, 0.03f), ["explode"] = (4, 0.04f), ["splatPoof"] = (5, 0.03f), ["nuke"] = (1, 0.5f), ["tideIn"] = (2, 0.3f), ["tideOut"] = (2, 0.3f),
		["paddle"] = (6, 0.04f), ["splash"] = (4, 0.05f), ["raft"] = (3, 0.05f),
	};

	Bank _bank = new();
	readonly Dictionary<string, AudioStream?> _streams = [];
	readonly AudioStreamPlayer[] _music = new AudioStreamPlayer[2], _amb = new AudioStreamPlayer[2];
	int _now;
	string? _world;
	readonly List<AudioStreamPlayer3D> _pool3 = [];
	readonly List<AudioStreamPlayer> _pool2 = [];
	int _next3, _next2;
	readonly Dictionary<string, (double last, List<double> ends)> _played = [];
	readonly List<double> _voiceEnds = [];
	int _music_, _amb_, _sfx, _voice;
	float _duck = 1;
	double _duckUntil;
	readonly Random _rnd = new();
	/** The levels a toggled channel had, for when it comes back. */
	float _wasMaster, _wasMusic, _wasAmbience;

	public override void _Ready()
	{
		Me = this;
		ProcessMode = ProcessModeEnum.Always;
		var text = Godot.FileAccess.GetFileAsString("res://assets/audio/bank.json");
		if (!string.IsNullOrEmpty(text)) _bank = JsonSerializer.Deserialize(text, Ui.BankJson.Default.Bank) ?? new();
		_music_ = Bus("Music");
		_amb_ = Bus("Ambience");
		_sfx = Bus("Sfx");
		_voice = Bus("Voice");
		// The master: a glue compressor, then a limiter (as the web's chain).
		var master = AudioServer.GetBusIndex("Master");
		if (AudioServer.GetBusEffectCount(master) == 0)
		{
			AudioServer.AddBusEffect(master, new AudioEffectCompressor { Threshold = -20, Ratio = 3, AttackUs = 8000, ReleaseMs = 250 });
			AudioServer.AddBusEffect(master, new AudioEffectHardLimiter { CeilingDb = -2 });
		}
		for (var i = 0; i < 2; i++)
		{
			AddChild(_music[i] = new AudioStreamPlayer { Bus = "Music", VolumeLinear = 0 });
			AddChild(_amb[i] = new AudioStreamPlayer { Bus = "Ambience", VolumeLinear = 0 });
		}
		for (var i = 0; i < Pool3D; i++)
		{
			var p = new AudioStreamPlayer3D { Bus = "Sfx", UnitSize = 6, MaxDistance = 250, AttenuationModel = AudioStreamPlayer3D.AttenuationModelEnum.InverseDistance };
			AddChild(p);
			_pool3.Add(p);
		}
		for (var i = 0; i < Pool2D; i++)
		{
			var p = new AudioStreamPlayer { Bus = "Sfx" };
			AddChild(p);
			_pool2.Add(p);
		}
		Ui.Settings.Changed += Apply;
		Apply(Ui.Settings.Current);
	}

	public override void _ExitTree()
	{
		Ui.Settings.Changed -= Apply;
		if (Me == this) Me = null;
	}

	static int Bus(string name)
	{
		var i = AudioServer.GetBusIndex(name);
		if (i >= 0) return i;
		AudioServer.AddBus();
		i = AudioServer.BusCount - 1;
		AudioServer.SetBusName(i, name);
		AudioServer.SetBusSend(i, "Master");
		return i;
	}

	/** The volumes, on a perceptual curve (as the web engine's). */
	void Apply(Ui.Settings s)
	{
		var a = s.Audio;
		static float C(float x) => x * x;
		var master = AudioServer.GetBusIndex("Master");
		AudioServer.SetBusVolumeLinear(master, C(a.Master) * 1.1f);
		AudioServer.SetBusVolumeLinear(_music_, C(a.Music) * 1.1f * _duck);
		AudioServer.SetBusVolumeLinear(_sfx, C(a.Sfx) * 1.05f);
		AudioServer.SetBusVolumeLinear(_voice, C(a.Voices) * 1.1f);
		AudioServer.SetBusVolumeLinear(_amb_, C(a.Ambience) * 1.2f);
	}

	AudioStream? Stream(string file)
	{
		if (_streams.TryGetValue(file, out var s)) return s;
		var path = $"res://assets/audio/{file}.ogg";
		s = ResourceLoader.Exists(path) ? GD.Load<AudioStream>(path) : null;
		return _streams[file] = s;
	}

	/** No music and no ambient bed (the hub and Create, quiet as on the web). */
	public const string Quiet = "quiet";

	/**
	 * Crossfade to a world's music and ambient bed ("meadow" … "cove", "title", "constellation").
	 * A world with none (`Quiet`) fades whatever plays away.
	 */
	public void SetWorld(string world)
	{
		if (world == _world) return;
		var first = _world == null;
		_world = world;
		var next = 1 - _now;
		foreach (var (players, files) in new[] { (_music, _bank.Music), (_amb, _bank.Ambience) })
		{
			var old = players[_now];
			var p = players[next];
			var ogg = files.TryGetValue(world, out var file) ? Stream(file) as AudioStreamOggVorbis : null;
			if (ogg == null && !old.Playing) continue;
			var tw = CreateTween().SetParallel();
			if (ogg != null)
			{
				ogg.Loop = true;
				p.Stream = ogg;
				p.VolumeLinear = 0;
				p.Play();
				tw.TweenProperty(p, "volume_linear", 1f, first ? 1.2f : Crossfade);
			}
			if (old.Playing)
			{
				tw.TweenProperty(old, "volume_linear", 0f, Crossfade);
				tw.Chain().TweenCallback(Callable.From(old.Stop));
			}
		}
		_now = next;
	}

	bool Allow(string key, int max, float gap)
	{
		var now = Time.GetTicksMsec() / 1000.0;
		if (!_played.TryGetValue(key, out var p)) _played[key] = p = (-1e9, []);
		if (now - p.last < gap) return false;
		p.ends.RemoveAll(e => e <= now);
		if (p.ends.Count >= max) return false;
		return true;
	}

	void Played(string key, double seconds)
	{
		var now = Time.GetTicksMsec() / 1000.0;
		var p = _played[key];
		p.ends.Add(now + seconds);
		_played[key] = (now, p.ends);
	}

	/** Play a sound effect: at `pos` in the world (else plain), pitched and as loud as asked. */
	public void Sfx(string name, Vector3? pos = null, float pitch = 1, float volume = 1)
	{
		if (!Ui.Settings.Current.Audio.MenuSounds && name is "uiHover" or "uiClick") return;
		var takes = _bank.Sfx.TryGetValue($"{name}:{_world}", out var keyed) ? keyed : _bank.Sfx.GetValueOrDefault(name);
		if (takes is not { Length: > 0 }) return;
		var (max, gap) = Throttle.GetValueOrDefault(name, (6, 0.02f));
		if (!Allow(name, max, gap)) return;
		if (Stream(takes[_rnd.Next(takes.Length)]) is not { } s) return;
		Played(name, s.GetLength());
		Play(s, pos, Math.Clamp(pitch, 0.25f, 4), volume, "Sfx");
	}

	void Play(AudioStream s, Vector3? pos, float pitch, float volume, string bus)
	{
		if (pos is { } at && Ui.Settings.Current.Audio.Spatial)
		{
			var p = _pool3[_next3++ % _pool3.Count];
			p.Stream = s;
			p.Bus = bus;
			p.PitchScale = pitch;
			p.VolumeLinear = volume;
			p.GlobalPosition = at;
			p.Play();
			return;
		}
		var q = _pool2[_next2++ % _pool2.Count];
		q.Stream = s;
		q.Bus = bus;
		q.PitchScale = pitch;
		q.VolumeLinear = volume;
		q.Play();
	}

	/** A Driftling's voice blip (each Driftling keeps its own, by its seed). */
	public void Voice(string kind, Vector3? pos = null, int seed = 0)
	{
		var now = Time.GetTicksMsec() / 1000.0;
		_voiceEnds.RemoveAll(e => e <= now);
		if (_voiceEnds.Count >= MaxVoices || !Allow("voice:" + kind, 3, 0.06f)) return;
		if (!_bank.Voice.TryGetValue(kind, out var takes) || takes.Length == 0) return;
		if (Stream(takes[(seed % takes.Length + takes.Length) % takes.Length]) is not { } s) return;
		var len = s.GetLength();
		Played("voice:" + kind, len);
		_voiceEnds.Add(now + len);
		Play(s, pos, 1, 1, "Voice");
	}

	/** A musical stinger in the world's key (win, lose, secret, star); the music ducks under it. */
	public void Stinger(string kind)
	{
		if (!_bank.Stinger.TryGetValue($"{kind}:{_world}", out var file) && !_bank.Stinger.TryGetValue($"{kind}:meadow", out file)) return;
		if (Stream(file) is not { } s) return;
		Play(s, null, 1, 0.9f, "Music");
		_duck = 0.35f;
		_duckUntil = Time.GetTicksMsec() / 1000.0 + MathF.Min(2.5f, (float)s.GetLength());
		Apply(Ui.Settings.Current);
	}

	public override void _Process(double delta)
	{
		using var probe = new Tools.AllocProbe("Sound");
		if (_duck < 1 && Time.GetTicksMsec() / 1000.0 > _duckUntil)
		{
			_duck = MathF.Min(1, _duck + (float)delta * 0.9f);
			Apply(Ui.Settings.Current);
		}
	}

	public override void _Notification(int what)
	{
		// Quiet in the background, if the player wants it.
		if (what is (int)NotificationApplicationFocusOut or (int)NotificationApplicationFocusIn && Ui.Settings.Current.Audio.MuteInBackground)
			AudioServer.SetBusMute(AudioServer.GetBusIndex("Master"), what == (int)NotificationApplicationFocusOut);
	}

	/** The audio keys work everywhere: mute, volume, music and ambience on and off. */
	public override void _UnhandledInput(InputEvent e)
	{
		if (e is not InputEventKey { Pressed: true, Echo: false } k || k.CtrlPressed || k.MetaPressed || k.AltPressed) return;
		switch (Ui.Settings.ActionOf(k.Keycode))
		{
			case "mute": Ui.Settings.Update(s => s.Audio.Master = Toggle(s.Audio.Master, ref _wasMaster)); break;
			case "musicToggle": Ui.Settings.Update(s => s.Audio.Music = Toggle(s.Audio.Music, ref _wasMusic)); break;
			case "ambienceToggle": Ui.Settings.Update(s => s.Audio.Ambience = Toggle(s.Audio.Ambience, ref _wasAmbience)); break;
			case "volUp": Ui.Settings.Update(s => s.Audio.Master = MathF.Round(Math.Clamp(s.Audio.Master + 0.1f, 0, 1) * 100) / 100); break;
			case "volDown": Ui.Settings.Update(s => s.Audio.Master = MathF.Round(Math.Clamp(s.Audio.Master - 0.1f, 0, 1) * 100) / 100); break;
			default: return;
		}
		GetViewport().SetInputAsHandled();
	}

	/** A channel off (remembering its level), or back on. */
	static float Toggle(float level, ref float was)
	{
		if (level <= 0) return was > 0 ? was : 0.7f;
		was = level;
		return 0;
	}
}
