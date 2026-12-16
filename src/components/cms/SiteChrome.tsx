"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

export default function SiteChrome({ children }: { children: ReactNode }) {
    const pathname = usePathname();
    // The CMS and the redesign's tickets page draw their own header and footer.
    if (pathname === "/cms" || pathname.startsWith("/cms/") || pathname === "/tickets") return null;
    return children;
}
