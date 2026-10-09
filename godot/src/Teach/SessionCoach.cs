namespace Driftlings.Teaching;

/** What a click in play would go to: a junction's arrow, a signpost, or a Driftling. */
public enum TargetKind { Arrow, Post, Driftling }

/** A click's target (play/aim.ts `Target`): the junction and way, or the Driftling. */
public readonly record struct Target(TargetKind Kind, int Node = -1, int Edge = -1, int Driftling = -1);

/**
 * A layer that teaches over a play session (apps/game/src/v2/play/types.ts SessionCoach: the first
 * lesson's coach). The session asks it before a click acts or the Driftlings are let out, runs it
 * each frame, and lets it take over the finish.
 */
public interface ISessionCoach
{
	/** The coach holds the game still (the lesson's gentle pause): no ticks run; the sim is never touched. */
	bool Holding { get; }
	/** The arrow it lights up (null: none). */
	(int node, int edge)? HotArrow { get; }
	/** May this click go ahead? (false: the coach says why). */
	bool Allow(Target t);
	/** May the Driftlings be let out now? */
	bool MayLetOut();
	/** They've been let out. */
	void LetOut();
	void Frame(float now, float dt);
	/** The level is over: true when the coach shows what comes next (no results card). */
	bool Finish(bool passed);
}
