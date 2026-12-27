import type { CSSProperties } from "react";
import "./Snowfall.css";

/**
 * 全ページ共通の降雪効果。コンテンツの背後に表示する。
 * 撤去するときは、このファイルと Snowfall.css、app/layout.tsx の <Snowfall /> を消す。
 */
const FLAKE_COUNT = 54;
const CRYSTAL_RANGE = 40;
const CHIP_VARIANTS = 4;

// レンダーを純粋に保つため、乱数ではなく添字から散らばった値を作る。
const FLAKES = Array.from({ length: FLAKE_COUNT }, (_, i) => {
  const spread = (ratio: number) => (i * ratio) % 1;
  const isCrystal = i % 3 === 0 && i < CRYSTAL_RANGE;
  const duration = 11 + spread(0.414) * 12;
  const size = isCrystal ? 14 + spread(0.732) * 10 : 5 + spread(0.732) * 4;
  return {
    id: `flake-${i}`,
    className: isCrystal ? "snow-flake snow-crystal" : `snow-flake snow-chip snow-chip-${i % CHIP_VARIANTS}`,
    style: {
      left: `${(spread(0.618) * 100).toFixed(1)}%`,
      "--flake-size": `${size.toFixed(1)}px`,
      "--flake-duration": `${duration.toFixed(1)}s`,
      // 負の遅延で、表示した瞬間から画面全体に雪がある状態にする。
      "--flake-delay": `${(-spread(0.291) * duration).toFixed(1)}s`,
      "--flake-sway": `${(16 + spread(0.557) * 32).toFixed(0)}px`,
    } as CSSProperties,
  };
});

export function Snowfall() {
  return (
    <div className="snowfall" aria-hidden="true">
      {FLAKES.map((flake) => (
        <span key={flake.id} className={flake.className} style={flake.style} />
      ))}
    </div>
  );
}
