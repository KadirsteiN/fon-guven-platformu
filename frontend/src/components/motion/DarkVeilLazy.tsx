"use client";

import dynamic from "next/dynamic";

/** DarkVeil'i yalnızca istemcide ve tembel yükler (SSR kapalı, LCP'yi bloklamaz). */
const DarkVeilLazy = dynamic(() => import("./DarkVeil"), {
  ssr: false,
  loading: () => null,
});

export default DarkVeilLazy;
