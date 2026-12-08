"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

const HUB_LINKS = [
  { href: "/bulletins", label: "Fon Bültenleri" },
  { href: "/glossary", label: "Finansal Sözlük" },
  { href: "/survey", label: "Yatırımcı Araştırması" },
];

export default function KnowledgeHubNav() {
  const pathname = usePathname() || "/bulletins";

  return (
    <nav
      aria-label="Bilgi Merkezi bölümleri"
      className="flex gap-1 overflow-x-auto border-b border-black/[0.08] dark:border-white/[0.08] -mx-1 px-1"
    >
      {HUB_LINKS.map((item) => {
        const active =
          pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={`relative h-10 px-3.5 inline-flex items-center text-[13.5px] whitespace-nowrap transition-colors ${
              active
                ? "text-[#171717] dark:text-[#e8ebf0] font-medium"
                : "text-[#525252] dark:text-[#9aa4b2] hover:text-[#171717] dark:hover:text-[#e8ebf0]"
            }`}
          >
            {item.label}
            {active && (
              <span
                aria-hidden="true"
                className="absolute left-2 right-2 -bottom-px h-[2px] rounded-full bg-[#1d4ed8] dark:bg-[#5b9cff]"
              />
            )}
          </Link>
        );
      })}
    </nav>
  );
}
