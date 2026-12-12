"use client";

import { useLayoutEffect } from "react";
import { consumeWordScrollReset } from "@/lib/word-scroll-reset";

/**
 * 類義語・同レベル単語リンクから来たときだけ、単語詳細を先頭から表示する。
 * 描画前に動く useLayoutEffect で、スケルトンの段階から先頭に合わせる。
 */
export function WordScrollReset({ slug }: { slug: string }) {
  useLayoutEffect(() => {
    if (consumeWordScrollReset(slug)) {
      window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    }
  }, [slug]);

  return null;
}
