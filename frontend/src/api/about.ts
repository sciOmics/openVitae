import { useQuery } from "@tanstack/react-query";
import { api, unwrap } from "./client";

/** The server's version, from its health check. */
export function useServerVersion() {
  return useQuery({
    queryKey: ["health"],
    queryFn: () => unwrap(api.GET("/api/health")),
    select: (health) => health.version,
    staleTime: Infinity,
  });
}
