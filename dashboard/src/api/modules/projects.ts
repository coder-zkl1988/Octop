import { request } from "../request";

/** A user's conversation group ("分组"), optionally linked to a local folder. */
export interface Project {
  project_id: string;
  name: string;
  /** Absolute host folder; empty when the group links none. */
  folder: string;
  created_at: number;
  updated_at: number;
}

/** A conversation filed under a group, across experts. */
export interface ProjectThread {
  thread_id: string;
  agent_id: string;
  title: string | null;
  last_active: number;
  created_at: number;
  pinned: boolean;
}

export const projectsApi = {
  list: () => request<Project[]>("/projects"),

  create: (body: { name: string; folder?: string }) =>
    request<Project>("/projects", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  update: (projectId: string, body: { name?: string; folder?: string }) =>
    request<Project>(`/projects/${encodeURIComponent(projectId)}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),

  delete: (projectId: string) =>
    request<void>(`/projects/${encodeURIComponent(projectId)}`, {
      method: "DELETE",
    }),

  threads: (projectId: string, limit = 50) =>
    request<ProjectThread[]>(
      `/projects/${encodeURIComponent(projectId)}/threads?limit=${limit}`,
    ),
};
