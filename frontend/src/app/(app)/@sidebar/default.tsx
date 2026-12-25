import { MainNav } from '@/features/shell/MainNav';

/**
 * Used on a full page load of a URL without a sidebar page. Every page of the app has its own file in this
 * slot: on client-side navigation an unmatched slot keeps showing the previous page's menu.
 */
export default function SidebarDefault() {
  return <MainNav />;
}
