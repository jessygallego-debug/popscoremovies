"use client";

import { createContext, ReactNode, useContext } from "react";
import type { CommunityOverview } from "@/lib/community-overview";

const CommunityDataContext = createContext<CommunityOverview | null>(null);

export default function CommunityDataProvider({
  children,
  initialData,
}: {
  children: ReactNode;
  initialData: CommunityOverview;
}) {
  return (
    <CommunityDataContext.Provider value={initialData}>
      {children}
    </CommunityDataContext.Provider>
  );
}

export function useCommunityData() {
  const data = useContext(CommunityDataContext);

  if (!data) {
    throw new Error("useCommunityData must be used inside CommunityDataProvider.");
  }

  return data;
}
