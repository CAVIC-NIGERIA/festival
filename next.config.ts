import type { NextConfig } from "next";

// Old addresses of the previous site design, sent to the matching page of the
// redesign (static pages in public/). Temporary redirects, so they can change.
const moved: [string, string][] = [
    ["/2027", "/festival-2027.html"],
    ["/2026", "/festival-2026.html"],
    ["/2025", "/festival-2025.html"],
    ["/festival/2023", "/festival-2023.html"],
    ["/festival/2024", "/festival-2024.html"],
    ["/festival/2025", "/festival-2025.html"],
    ["/festival/2026", "/festival-2026.html"],
    ["/festival/2027", "/festival-2027.html"],
    ["/workshop/2022", "/workshops.html"],
    ["/workshop/2023", "/workshops.html"],
    ["/workshop/2024", "/workshops.html"],
    ["/workshop/2025", "/workshops.html"],
    ["/workshop/2026", "/workshops.html"],
    ["/gallery", "/gallery.html"],
    ["/contact", "/visit.html#contact"],
    ["/upcoming-event", "/festival-2027.html"],
    ["/index.html", "/"],
];

const nextConfig: NextConfig = {
    async rewrites() {
        return {
            // The home page is the redesign's index.html.
            beforeFiles: [
                { source: "/", destination: "/index.html" },
                { source: "/tickets.html", destination: "/tickets" },
            ],
            afterFiles: [],
            fallback: [],
        };
    },
    async redirects() {
        return moved.map(([source, destination]) => ({ source, destination, permanent: false }));
    },
    async headers() {
        const privateHeaders = [
            { key: "Referrer-Policy", value: "no-referrer" },
            { key: "Cache-Control", value: "private, no-store" },
        ];
        return [
            ...["/orders/:path*", "/dashboard/:path*", "/login", "/api/:path*"]
                .map(source => ({ source, headers: privateHeaders })),
            { source: "/cms/:path*", headers: [
                ...privateHeaders,
                { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" },
                { key: "X-Frame-Options", value: "DENY" },
            ] },
        ];
    },
    images: {
        localPatterns: [{ pathname: "/*" }, { pathname: "/images/**" }, { pathname: "/fest-speaker/**" }],
    },
};

export default nextConfig;
