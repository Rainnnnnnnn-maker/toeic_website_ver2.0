/**
 * 単語詳細ページ内のリンク（類義語・同レベル単語）から別の単語へ移ったとき、
 * 遷移先を必ずページ先頭から表示するための一回限りの合図。
 *
 * Next.js は遷移先の page セグメントの先頭が画面内にあるとスクロールしない。
 * 未キャッシュの遷移では短いスケルトンが先に描画されてブラウザがスクロール位置を
 * 切り詰めるため、page 部分が画面内に入ったと判定され、レイアウト側のヘッダーが
 * 見切れたまま残る。さらに本文が流れ込むと、スクロールアンカリングが元の位置付近まで
 * 押し戻す。
 *
 * リンクの `onNavigate` で合図を立て、遷移先の `[word]` レイアウトが最初に
 * コミットされた時点（スケルトン表示時）で消費する。戻る/進むでは合図が立たないので、
 * ブラウザのスクロール復元は妨げない。
 */
let pendingSlug: string | null = null;

export function requestWordScrollReset(slug: string): void {
  pendingSlug = slug;
}

/**
 * 合図を消費し、`slug` 宛てだったときだけ true を返す。
 * 宛先が違っても合図は捨てる（遷移が戻る操作などで中断された後に、
 * 別の単語ページで誤ってスクロールしないようにするため）。
 */
export function consumeWordScrollReset(slug: string): boolean {
  const matched = pendingSlug === slug;
  pendingSlug = null;
  return matched;
}
