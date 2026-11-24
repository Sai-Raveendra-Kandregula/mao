import { useRef } from "react";
import {
  Outlet,
  RouterContextProvider,
  useMatches,
  useRouter,
} from "@tanstack/react-router";

export function FrozenOutlet() {
  const router = useRouter();
  const matches = useMatches();

  // Snapshot the router and its current matches when this component first mounts
  const frozenRouterRef = useRef<typeof router | null>(null);

  if (!frozenRouterRef.current) {
    frozenRouterRef.current = {
      ...router,
      state: {
        ...router.state,
        matches,
      },
    } as typeof router;
  }

  return (
    <RouterContextProvider router={frozenRouterRef.current}>
      <Outlet />
    </RouterContextProvider>
  );
}