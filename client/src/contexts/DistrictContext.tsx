import { createContext, useContext, useState, useEffect, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";

interface District {
  id: number;
  name: string;
  slug: string;
  googleCalendarEmbedUrl: string | null;
  googleCalendarId: string | null;
  meetingLink: string | null;
  iCalUrl: string | null;
}

interface DistrictContextType {
  districts: District[];
  currentDistrict: District | null;
  setCurrentDistrictId: (id: number) => void;
  isLoading: boolean;
}

const DistrictContext = createContext<DistrictContextType | null>(null);

export function DistrictProvider({ children }: { children: ReactNode }) {
  const [currentDistrictId, setCurrentDistrictId] = useState<number | null>(() => {
    const saved = localStorage.getItem("currentDistrictId");
    return saved ? parseInt(saved, 10) : null;
  });

  const { data: districts = [], isLoading } = useQuery<District[]>({
    queryKey: ["/api/districts"],
  });

  useEffect(() => {
    if (districts.length > 0 && currentDistrictId === null) {
      setCurrentDistrictId(districts[0].id);
    }
  }, [districts, currentDistrictId]);

  useEffect(() => {
    if (currentDistrictId !== null) {
      localStorage.setItem("currentDistrictId", String(currentDistrictId));
    }
  }, [currentDistrictId]);

  const currentDistrict = districts.find(d => d.id === currentDistrictId) || null;

  return (
    <DistrictContext.Provider
      value={{
        districts,
        currentDistrict,
        setCurrentDistrictId,
        isLoading,
      }}
    >
      {children}
    </DistrictContext.Provider>
  );
}

export function useDistrict() {
  const context = useContext(DistrictContext);
  if (!context) {
    throw new Error("useDistrict must be used within a DistrictProvider");
  }
  return context;
}
