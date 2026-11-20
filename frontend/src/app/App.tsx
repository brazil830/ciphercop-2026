import { BrowserRouter, useInRouterContext } from "react-router-dom";
import { getVisibleNavigation } from "../constants/navigation";
import type { User } from "../types";
import { AppProviders } from "./providers/AppProviders";
import { AppRouter } from "./router/AppRouter";

export type NavItem = string;

/** Role-aware navigation IDs matching the visible sidebar items for a user. */
export function navForRole(user: User): NavItem[] {
  return getVisibleNavigation(user).flatMap((section) => section.items.map((item) => item.id));
}

function MaybeRouter() {
  const inRouter = useInRouterContext();
  if (inRouter) return <AppRouter />;
  return (
    <BrowserRouter>
      <AppRouter />
    </BrowserRouter>
  );
}

export function App() {
  return (
    <AppProviders>
      <MaybeRouter />
    </AppProviders>
  );
}
