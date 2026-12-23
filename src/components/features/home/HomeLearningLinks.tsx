import Link from "next/link";
import { ArrowRight, BookOpen, CalendarDays, Search, Star } from "lucide-react";
import { WORD_LEVEL_INFO, WORD_LEVEL_ORDER } from "@/lib/word-level";
import { TODAY_WORDS_COUNT } from "@/lib/word-select";

const scoreLabels = WORD_LEVEL_ORDER.map((level) => WORD_LEVEL_INFO[level].score).join("・");

export function HomeLearningLinks() {
  return (
    <nav aria-label="TOEIC単語学習を始める" className="flex flex-col gap-2.5 sm:flex-row">
      <Link
        href="/today-words"
        prefetch={false}
        className="group inline-flex min-h-14 items-center justify-between gap-3 rounded-xl bg-blue-700 px-4 py-2 text-sm font-bold text-white shadow-sm transition-colors hover:bg-blue-800 active:bg-blue-900 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 sm:justify-start"
      >
        <span className="inline-flex items-center gap-2.5">
          <CalendarDays className="size-5 shrink-0" aria-hidden />
          <span>今日のおすすめ{TODAY_WORDS_COUNT}語を始める</span>
        </span>
        <ArrowRight className="size-4 shrink-0 motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5" aria-hidden />
      </Link>
      <Link
        href="/words#word-explorer"
        prefetch={false}
        className="group inline-flex min-h-14 items-center justify-between gap-3 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-bold text-slate-800 shadow-xs transition-colors hover:border-blue-300 hover:bg-blue-50 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 sm:justify-start"
      >
        <span className="inline-flex items-center gap-2.5">
          <Search className="size-5 shrink-0 text-blue-700" aria-hidden />
          <span className="flex flex-col gap-0.5">
            <span>目標スコアから単語を探す</span>
            <span className="text-xs font-medium text-slate-600">{scoreLabels}</span>
          </span>
        </span>
        <ArrowRight className="size-4 shrink-0 text-slate-500 motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5" aria-hidden />
      </Link>
    </nav>
  );
}

const reviewLinkClass = "inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold text-slate-700 transition-colors hover:bg-white hover:text-blue-800 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2";

export function HomeReviewLinks() {
  return (
    <nav aria-label="学習と復習のツール" className="flex flex-wrap items-center gap-1">
      <Link href="/study" prefetch={false} className={reviewLinkClass}>
        <BookOpen className="size-4" aria-hidden />
        学習モード
      </Link>
      <Link href="/favorites" prefetch={false} className={reviewLinkClass}>
        <Star className="size-4" aria-hidden />
        お気に入り
      </Link>
    </nav>
  );
}
