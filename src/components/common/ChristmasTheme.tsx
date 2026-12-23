"use client";

import { useSyncExternalStore, type CSSProperties } from "react";
import { getTodayKey } from "@/lib/word-select";
import "./ChristmasTheme.css";

/**
 * 期間限定のクリスマス背景。最終日を過ぎると再デプロイなしで自動的に消える。
 * 撤去するときは、このファイルと ChristmasTheme.css、app/layout.tsx の <ChristmasTheme /> を消す。
 */
const LAST_DATE_KEY = "2026-12-25";

const FLAKE_COUNT = 40;

// レンダーを純粋に保つため、乱数ではなく添字から散らばった値を作る。
const FLAKES = Array.from({ length: FLAKE_COUNT }, (_, i) => {
  const spread = (ratio: number) => (i * ratio) % 1;
  const isCrystal = i % 3 === 0;
  const duration = 11 + spread(0.414) * 12;
  return {
    className: `christmas-flake ${isCrystal ? "christmas-flake-crystal" : "christmas-flake-dot"}`,
    style: {
      left: `${spread(0.618) * 100}%`,
      "--flake-size": `${isCrystal ? 14 + spread(0.732) * 10 : 5 + spread(0.732) * 6}px`,
      "--flake-duration": `${duration}s`,
      // 負の遅延で、表示した瞬間から画面全体に雪がある状態にする。
      "--flake-delay": `${-spread(0.291) * duration}s`,
      "--flake-sway": `${16 + spread(0.557) * 32}px`,
    } as CSSProperties,
  };
});

// 開いたままのタブでも期限切れで消えるよう、定期的に、またタブに戻った時点で日付を見直す。
const subscribeToDate = (onChange: () => void) => {
  const timer = setInterval(onChange, 60_000);
  document.addEventListener("visibilitychange", onChange);
  return () => {
    clearInterval(timer);
    document.removeEventListener("visibilitychange", onChange);
  };
};
const isChristmasSeason = () => getTodayKey() <= LAST_DATE_KEY;
// 静的プリレンダーに日付を焼き込まないよう、サーバーでは常に描画しない。
const getServerSnapshot = () => false;

function Garland() {
  return (
    <svg className="christmas-garland" aria-hidden="true">
      <defs>
        <pattern id="christmas-garland" width="120" height="30" patternUnits="userSpaceOnUse">
          <path d="M0 2 Q60 20 120 2" fill="none" stroke="#3f6b57" strokeWidth="1.5" />
          <ellipse cx="15" cy="11" rx="3.5" ry="5" fill="#dc2626" />
          <ellipse cx="45" cy="15.5" rx="3.5" ry="5" fill="#f5b301" />
          <ellipse cx="75" cy="15.5" rx="3.5" ry="5" fill="#15915b" />
          <ellipse cx="105" cy="11" rx="3.5" ry="5" fill="#2f7fd6" />
        </pattern>
      </defs>
      <rect width="100%" height="30" fill="url(#christmas-garland)" />
    </svg>
  );
}

function Tree({ className }: { className: string }) {
  return (
    <svg className={`christmas-tree ${className}`} viewBox="0 0 120 190" aria-hidden="true">
      <rect x="53" y="160" width="14" height="30" fill="#7c5236" />
      <path d="M60 78 L112 164 H8 Z" fill="#1c6b4a" />
      <path d="M60 46 L102 120 H18 Z" fill="#237a56" />
      <path d="M60 16 L90 76 H30 Z" fill="#2b8a63" />
      <path d="M60 16 L74 44 Q67 39 60 45 Q53 39 46 44 Z" fill="#fff" />
      <path d="M60 4 L63.5 12 L72 12.8 L65.6 18.4 L67.5 27 L60 22.5 L52.5 27 L54.4 18.4 L48 12.8 L56.5 12 Z" fill="#f5b301" />
      <circle cx="50" cy="66" r="4" fill="#dc2626" />
      <circle cx="72" cy="94" r="4" fill="#f5b301" />
      <circle cx="42" cy="108" r="4" fill="#fff" />
      <circle cx="82" cy="142" r="4" fill="#dc2626" />
      <circle cx="56" cy="136" r="4" fill="#f5b301" />
      <circle cx="28" cy="152" r="4" fill="#dc2626" />
    </svg>
  );
}

export function ChristmasTheme() {
  const isVisible = useSyncExternalStore(subscribeToDate, isChristmasSeason, getServerSnapshot);
  if (!isVisible) return null;

  return (
    <>
      <div className="christmas-theme" aria-hidden="true">
        <Tree className="christmas-tree-left" />
        <Tree className="christmas-tree-right" />
        <div className="christmas-ground" />
        {FLAKES.map((flake, i) => (
          <span key={i} className={flake.className} style={flake.style} />
        ))}
      </div>
      <Garland />
    </>
  );
}
