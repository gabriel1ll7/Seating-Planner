import { useQuery } from "@tanstack/react-query";
import { getVenue, isVenueMissing } from "@/lib/api/venues"; // Use @ alias for src/

export const venueQueryKey = (slug: string | null | undefined) =>
  ["venue", slug ?? null] as const;

/**
 * Custom hook to fetch venue data by slug.
 * @param slug - The venue slug (string) or null/undefined if no slug is available.
 */
export const useVenueQuery = (slug: string | null | undefined) =>
  useQuery({
    queryKey: venueQueryKey(slug),
    queryFn: ({ signal }) => getVenue(slug!, signal),
    enabled: !!slug,
    networkMode: "always", // Report an error when offline instead of pausing
    refetchOnReconnect: true,
    retry: (failures, error) => failures < 2 && !isVenueMissing(error),
  });
