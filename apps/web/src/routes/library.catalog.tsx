import { createFileRoute, redirect } from "@tanstack/react-router";

/** The book catalog moved to Setup > Library (admins); old links and bookmarks land there. */
export const Route = createFileRoute("/library/catalog")({
  beforeLoad: () => {
    throw redirect({ to: "/setup/library" });
  },
});
