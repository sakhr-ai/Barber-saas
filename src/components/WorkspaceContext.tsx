"use client";

import { createContext, useContext } from "react";

export type WorkspaceShop = {
  id: string;
  name: string;
  slug: string;
  loyalty_stamp_goal: number;
  loyalty_max_stamps_per_visit: number;
  loyalty_logo_path?: string | null;
  loyalty_icon?: string | null;
  role?: string;
};

type WorkspaceContextValue = {
  shops: WorkspaceShop[];
  activeShop: WorkspaceShop | null;
  loading: boolean;
  updateActiveShop: (updates: Partial<WorkspaceShop>) => void;
};

export const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function useWorkspace() {
  const value = useContext(WorkspaceContext);
  if (!value) throw new Error("useWorkspace must be used inside AppShell");
  return value;
}
