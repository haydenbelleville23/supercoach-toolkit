import { pageMetadata, TOOL_PAGES } from "@/lib/pageMetadata";

export const metadata = pageMetadata(TOOL_PAGES.fixtureDifficulty);

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
