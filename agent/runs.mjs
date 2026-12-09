import { loadProject, readThreadEvents, setPatchStatus } from "../store.mjs";
import { threadRunning, waitingPatchId } from "./graph.mjs";

export {
  runDirector,
  resumeDirector,
  threadRunning,
  projectRunning,
} from "./graph.mjs";

export async function recoverPendingProject(project) {
  const patch = project.pendingPatch;
  const thread = patch?.thread_id;
  if (!thread || patch.source !== "agent" || threadRunning(thread))
    return project;
  if ((await waitingPatchId(project, thread)) === patch.patch_id)
    return project;

  // Check again after reading SQLite: the sample or proposal could have been replaced.
  const latest = loadProject(project.meta.id);
  if (
    latest.meta.createdAt === project.meta.createdAt &&
    latest.pendingPatch?.patch_id === patch.patch_id &&
    latest.pendingPatch.run_id === patch.run_id &&
    !threadRunning(thread)
  ) {
    setPatchStatus(project.meta.id, patch.patch_id, "discarded");
    latest.pendingPatch = null;
  }
  return latest;
}

export async function threadState(project, threadId) {
  project = await recoverPendingProject(project);
  const events = readThreadEvents(project.meta.id, threadId);
  const messages = [];
  for (const event of events) {
    if (event.type === "run_start" && event.message)
      messages.push({ role: "user", content: event.message });
    if (event.type === "resume" && event.note)
      messages.push({ role: "user", content: event.note });
    if (event.type === "assistant")
      messages.push({ role: "assistant", content: event.text });
  }
  const running = threadRunning(threadId);
  const patch = project.pendingPatch;
  const pendingPatch =
    !running && patch?.source === "agent" && patch.thread_id === threadId
      ? patch
      : null;
  return {
    messages,
    pendingPatch,
    status: running ? "running" : pendingPatch ? "pending" : "idle",
    events,
  };
}
