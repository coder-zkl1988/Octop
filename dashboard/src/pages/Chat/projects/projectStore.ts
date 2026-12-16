import { useCallback, useEffect, useSyncExternalStore } from "react";
import { projectsApi, type Project } from "../../../api/modules/projects";

/**
 * Conversation groups ("分组") shared by the composer chip, the sidebar and
 * new-chat creation. One module-level copy so every view agrees.
 */

type Snapshot = {
  projects: Project[];
  loaded: boolean;
  /** Group a new conversation is filed under; null for none. */
  draftProjectId: string | null;
  /** Bumped whenever a conversation joins or leaves a group. */
  threadsVersion: number;
};

const DRAFT_KEY = "octop.chat.draftProject";

function readDraft(): string | null {
  try {
    return localStorage.getItem(DRAFT_KEY) || null;
  } catch {
    return null;
  }
}

let snapshot: Snapshot = {
  projects: [],
  loaded: false,
  draftProjectId: readDraft(),
  threadsVersion: 0,
};
const listeners = new Set<() => void>();
let inflight: Promise<void> | null = null;

function emit(next: Partial<Snapshot>) {
  snapshot = { ...snapshot, ...next };
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function loadProjects(force = false): Promise<void> {
  if (inflight) return inflight;
  if (snapshot.loaded && !force) return Promise.resolve();
  inflight = projectsApi
    .list()
    .then((projects) => {
      const draft = snapshot.draftProjectId;
      emit({
        projects,
        loaded: true,
        // A deleted group must not keep filing new conversations.
        ...(draft && !projects.some((p) => p.project_id === draft)
          ? { draftProjectId: null }
          : {}),
      });
      if (draft && !projects.some((p) => p.project_id === draft)) {
        persistDraft(null);
      }
    })
    .catch(() => {
      emit({ loaded: true });
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

function persistDraft(projectId: string | null) {
  try {
    if (projectId) localStorage.setItem(DRAFT_KEY, projectId);
    else localStorage.removeItem(DRAFT_KEY);
  } catch {
    /* private mode: keep it in memory only */
  }
}

export function getDraftProjectId(): string | null {
  return snapshot.draftProjectId;
}

export function setDraftProjectId(projectId: string | null) {
  persistDraft(projectId);
  emit({ draftProjectId: projectId });
}

export function notifyProjectThreadsChanged() {
  emit({ threadsVersion: snapshot.threadsVersion + 1 });
}

export async function createProject(body: {
  name: string;
  folder?: string;
}): Promise<Project> {
  const project = await projectsApi.create(body);
  emit({
    projects: [
      project,
      ...snapshot.projects.filter((p) => p.project_id !== project.project_id),
    ],
  });
  return project;
}

export async function updateProject(
  projectId: string,
  body: { name?: string; folder?: string },
): Promise<Project> {
  const project = await projectsApi.update(projectId, body);
  emit({
    projects: snapshot.projects.map((p) =>
      p.project_id === projectId ? project : p,
    ),
  });
  return project;
}

export async function deleteProject(projectId: string): Promise<void> {
  await projectsApi.delete(projectId);
  emit({
    projects: snapshot.projects.filter((p) => p.project_id !== projectId),
  });
  if (snapshot.draftProjectId === projectId) setDraftProjectId(null);
  notifyProjectThreadsChanged();
}

/** Move a group to the top after a conversation joins it (server does the same). */
export function touchProject(projectId: string) {
  const found = snapshot.projects.find((p) => p.project_id === projectId);
  if (!found) return;
  emit({
    projects: [
      { ...found, updated_at: Math.floor(Date.now() / 1000) },
      ...snapshot.projects.filter((p) => p.project_id !== projectId),
    ],
  });
}

export function useProjectStore(): Snapshot & {
  reload: () => Promise<void>;
} {
  const state = useSyncExternalStore(subscribe, () => snapshot);
  useEffect(() => {
    void loadProjects();
  }, []);
  const reload = useCallback(() => loadProjects(true), []);
  return { ...state, reload };
}

/** Last path segment, for naming a group after its folder. */
export function folderName(path: string): string {
  const parts = path.replace(/\\/g, "/").replace(/\/+$/, "").split("/");
  return parts.filter(Boolean).pop() || path;
}

/** A name not yet used by another group: "Claw", "Claw (2)", … */
export function uniqueProjectName(base: string, projects: Project[]): string {
  const taken = new Set(projects.map((p) => p.name));
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base} (${n})`)) n += 1;
  return `${base} (${n})`;
}

/** Test hook: forget everything loaded so far. */
export function resetProjectStoreForTests() {
  inflight = null;
  snapshot = {
    projects: [],
    loaded: false,
    draftProjectId: readDraft(),
    threadsVersion: 0,
  };
  listeners.forEach((listener) => listener());
}
