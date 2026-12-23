/** The getting-started checklist on Home (components/onboarding/GettingStarted.tsx): steps from what has really happened. */

export interface GettingStartedInput {
  /** The chosen AI CLI is installed here, or an API key is saved */
  engineReady: boolean
  /** "Claude Code", "Codex" or "an API key" */
  engineName: string
  projects: number
  /** Projects that point at a folder or a repository */
  projectsWithCode: number
  tasks: number
  /** A run is in flight or a stage has finished */
  workStarted: boolean
  /** At least one task reached done */
  taskFinished: boolean
  /** Tasks waiting on the person right now */
  waiting: number
}

export interface GettingStartedStep {
  id: "engine" | "project" | "code" | "task" | "finish"
  title: string
  detail: string
  done: boolean
  optional?: boolean
  /** Where the button goes, and what it says, while the step is open */
  href?: string
  action?: string
}

export function gettingStartedSteps(s: GettingStartedInput): GettingStartedStep[] {
  const waiting = s.waiting > 0
    ? ` ${s.waiting} ${s.waiting === 1 ? "task is" : "tasks are"} waiting for you now.`
    : ""
  return [
    {
      id: "engine",
      title: "Choose who does the work",
      detail: s.engineReady
        ? `Work runs on ${s.engineName}. You can change it under Settings.`
        : s.engineName === "an API key"
          ? "Pick Claude Code or Codex if one is installed on this computer, or save an API key. Without either, stages show sample output."
          : `${s.engineName} was not found on this computer. Install it and sign in, or pick another engine.`,
      done: s.engineReady,
      href: "/settings?tab=engine",
      action: "Choose",
    },
    {
      id: "project",
      title: "Create a project",
      detail: "A project is one piece of software and the tasks you want done on it.",
      done: s.projects > 0,
      href: "/projects?new=1",
      action: "New project",
    },
    {
      id: "code",
      title: "Connect your code",
      detail: "Point the project at a folder on this computer or a GitHub repository. Gravel maps the code so the AI follows what is already there. You find it under the project's Settings tab.",
      done: s.projectsWithCode > 0,
      optional: true,
      href: s.projects > 0 ? "/projects" : undefined,
      action: "Open projects",
    },
    {
      id: "task",
      title: "Add a task and run it",
      detail: s.tasks > 0 && !s.workStarted
        ? "You have a task. Open the project and press Run engineers to start it."
        : "Write what you want built in one sentence, then press Run engineers. The task goes through analysis, a plan, the build and a review.",
      done: s.tasks > 0 && s.workStarted,
      href: s.projects > 0 ? "/projects" : undefined,
      action: "Open projects",
    },
    {
      id: "finish",
      title: "Answer its questions and approve its stages",
      detail: `The AI stops when it needs a decision or your approval. Everything that waits for you is on Home and under Attention; a task is done once its last stage is approved.${s.taskFinished ? "" : waiting}`,
      done: s.taskFinished,
      href: s.waiting > 0 ? "/attention" : undefined,
      action: "See what waits",
    },
  ]
}
