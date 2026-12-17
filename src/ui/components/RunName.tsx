import type { RunTask } from '../../core/sessions';

/** A subagent run named under its parent: the agent type as a badge, then the description (Behaviour 13); "subagent" for a run with no task. */
export function RunName({ task }: { task: RunTask | null }) {
  if (!task) return <>subagent</>;
  return (
    <>
      {task.agentType && <span className="badge">{task.agentType}</span>} {task.description}
    </>
  );
}
