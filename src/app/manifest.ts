import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Bridge School Workspace",
    short_name: "Bridge",
    description: "Offline-ready school workspace",
    start_url: "/",
    display: "standalone",
    background_color: "#FFFFFF",
    theme_color: "#1B6B3A",
  };
}
