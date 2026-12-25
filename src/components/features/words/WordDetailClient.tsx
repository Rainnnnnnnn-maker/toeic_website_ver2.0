"use client";

import { createPortal } from "react-dom";
import Link from "next/link";
import { WORD_LEVEL_INFO } from "@/lib/word-level";
import { WORD_LEVEL_CARD_STYLES } from "./wordLevelStyles";
import { Star, Volume2, Loader2, ArrowUpRight } from "lucide-react";
import { useFavorites } from "@/context/FavoritesContext";
import type { WordDetails } from "@/types/word";
import type { Word } from "@/data/words";
import { SnsShareButtons } from "@/components/features/sns/SnsShareButtons";
import { AudioErrorNotice } from "@/components/features/audio/AudioErrorNotice";
import type { AudioError } from "@/hooks/useTTS";
import { useTTS } from "@/hooks/useTTS";
import { useShareTarget } from "@/context/ShareTargetContext";
import { requestWordScrollReset } from "@/lib/word-scroll-reset";
import {
  shouldCollapseExamples,
  shouldCollapseItems,
  shouldCollapseMeaningDetails,
  shouldCollapseText,
} from "@/lib/word-detail-disclosure";
import { StudyAdvice } from "./StudyAdvice";
import { WordDetailDisclosure, WordDetailSection } from "./WordDetailSection";

type Props = {
  initialData: WordDetails;
  linkedWords?: Record<string, string>;
  relatedWords?: Word[];
  level?: 'important' | 'medium' | 'high';
};

export function WordDetailClient({ initialData, linkedWords = {}, relatedWords = [], level }: Props) {
  const { isFavorite, toggleFavorite } = useFavorites();
  const {
    audioError,
    retryAudio,
    audioLoading,
    sentenceAudioLoading,
    handlePlayAudio,
    handlePlaySentenceAudio
  } = useTTS(initialData.word);
  const { shareTarget } = useShareTarget();

  const data = initialData;
  const detailedMeaningCount = data.meanings.reduce(
    (count, meaning) => count + meaning.detailedMeanings.length,
    0,
  );
  const meaningDetailsAreLong = shouldCollapseMeaningDetails(data.meanings);

  return (
    <>
      {shareTarget &&
        createPortal(
          <SnsShareButtons
            url={`https://www.toeic-words.com/words/${data.word}`}
            title={`${data.word}の意味「${data.japaneseTranslation}」 | TOEIC重要単語`}
          />,
          shareTarget
        )}
      <div className="mt-0 p-4 bg-white rounded-xl border border-gray-100 shadow-xs relative flex flex-col gap-3 sm:p-5">
        <div className="border-b border-gray-100 pb-3">
          <div className="flex items-center gap-2 sm:gap-3">
            <h1 className="text-2xl text-slate-900 font-bold tracking-tight sm:text-3xl">{data.word}</h1>
            <button
              onClick={() => toggleFavorite(data.word)}
              className="shrink-0 inline-flex items-center justify-center size-11 sm:size-9 rounded-full border border-gray-200 bg-white text-slate-400 transition-all hover:text-amber-400 hover:border-amber-200 hover:bg-amber-50 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-amber-500"
              aria-label={isFavorite(data.word) ? "お気に入りから削除" : "お気に入りに追加"}
            >
              <Star
                size={18}
                fill={isFavorite(data.word) ? "#F59E0B" : "none"}
                color={isFavorite(data.word) ? "#F59E0B" : "currentColor"}
                strokeWidth={2}
              />
            </button>
            {level && (
              <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-semibold whitespace-nowrap ${WORD_LEVEL_CARD_STYLES[level].badgeClass}`}>
                {WORD_LEVEL_INFO[level].label}
              </span>
            )}
          </div>
          {data.pronunciation && (
            <div className="mt-1.5 inline-flex items-center gap-2">
              <span className="text-sm text-gray-600 font-mono bg-gray-50 border border-gray-200 rounded-sm px-1.5 py-0.5">{data.pronunciation}</span>
              <button
                type="button"
                className="inline-flex items-center justify-center size-11 shrink-0 sm:size-6 rounded-full bg-blue-50 text-blue-600 hover:bg-blue-100 transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-blue-500"
                onClick={() => handlePlayAudio(data.word)}
                disabled={audioLoading}
                aria-label="発音を再生"
              >
                {audioLoading ? <Loader2 className="animate-spin" size={12} /> : <Volume2 size={12} />}
              </button>
            </div>
          )}
        </div>

        <AudioErrorNotice error={audioError} targets={[`word:${data.word}`]} onRetry={retryAudio} />
        <section className="flex flex-col gap-2">
          <h2 className="text-xs font-bold tracking-wider uppercase text-slate-500 flex items-center gap-1.5">
            <span className="w-0.5 h-2.5 bg-indigo-500 rounded-full"></span>
            意味・解説
          </h2>
          
          <div className="bg-slate-50 rounded-lg p-3 border border-slate-100">
             <p className="text-base text-slate-900 font-medium">
              <span className="inline-flex items-center justify-center px-1.5 py-0.5 rounded-sm text-xs font-bold bg-slate-200 text-slate-700 mr-1.5">主要</span>
              {data.japaneseTranslation}
            </p>
          </div>

          {meaningDetailsAreLong ? (
            <WordDetailDisclosure
              title="品詞別の詳しい意味・例文"
              accentClassName="bg-indigo-500"
              meta={
                detailedMeaningCount > 0
                  ? `${detailedMeaningCount}例`
                  : `${data.meanings.length}品詞`
              }
              preview={data.meanings
                .map((meaning) => `${meaning.partOfSpeech}: ${meaning.meaning}`)
                .join(" / ")}
            >
              <MeaningDetails
                data={data}
                sentenceAudioLoading={sentenceAudioLoading}
                onPlaySentence={handlePlaySentenceAudio}
                audioError={audioError}
                retryAudio={retryAudio}
              />
            </WordDetailDisclosure>
          ) : (
            <MeaningDetails
              data={data}
              sentenceAudioLoading={sentenceAudioLoading}
              onPlaySentence={handlePlaySentenceAudio}
              audioError={audioError}
              retryAudio={retryAudio}
            />
          )}
        </section>

        {data.nuance && (
          <WordDetailSection
            id="word-nuance"
            title="ニュアンス"
            accentClassName="bg-amber-500"
            collapsible={shouldCollapseText(data.nuance)}
            preview={data.nuance}
          >
            <div className="bg-amber-50/50 rounded-lg p-3 border border-amber-100/50">
              <p className="text-sm text-slate-700 leading-relaxed">{data.nuance}</p>
            </div>
          </WordDetailSection>
        )}

        {data.etymology && (
          <WordDetailSection
            id="word-etymology"
            title="語源・成り立ち"
            accentClassName="bg-orange-500"
            collapsible={shouldCollapseText(data.etymology)}
            preview={data.etymology}
          >
            <div className="bg-orange-50/50 rounded-lg p-3 border border-orange-100/50">
              <p className="text-sm text-slate-700 leading-relaxed">{data.etymology}</p>
            </div>
          </WordDetailSection>
        )}

        {data.collocations && data.collocations.length > 0 && (
          <WordDetailSection
            id="word-collocations"
            title="よく使われる表現・コロケーション"
            accentClassName="bg-pink-500"
            collapsible={shouldCollapseItems(data.collocations)}
            meta={`${data.collocations.length}表現`}
            preview={data.collocations.join(" ・ ")}
          >
            <ul className="flex flex-wrap gap-1.5 list-none m-0 p-0">
              {data.collocations.map((col, i) => (
                <li key={`col-${i}`} className="px-2 py-1 rounded-sm bg-pink-50 text-pink-700 text-sm border border-pink-200 font-medium">
                  {col}
                </li>
              ))}
            </ul>
          </WordDetailSection>
        )}

        {data.wordForms.length > 0 && (
          <WordDetailSection
            id="word-forms"
            title="語形変化"
            accentClassName="bg-blue-500"
            collapsible={shouldCollapseItems(
              data.wordForms.map((wordForm) => `${wordForm.form}${wordForm.type}`),
            )}
            meta={`${data.wordForms.length}語`}
            preview={data.wordForms.map((wordForm) => wordForm.form).join(" ・ ")}
          >
            <ul className="flex flex-wrap gap-1.5 list-none m-0 p-0">
              {data.wordForms.map((wf, i) => (
                <li key={`${wf.form}-${i}`} className="px-2 py-1 rounded-sm bg-slate-50 text-slate-700 text-sm border border-slate-200 flex items-center gap-1.5">
                  <span className="font-medium">{wf.form}</span>
                  <span className="text-xs text-slate-400 bg-white px-1 rounded-sm border border-slate-100">
                    {wf.type}
                  </span>
                </li>
              ))}
            </ul>
          </WordDetailSection>
        )}

        {data.synonyms.length > 0 && (
          <WordDetailSection
            id="word-synonyms"
            title="類義語"
            accentClassName="bg-green-500"
            collapsible={shouldCollapseItems(data.synonyms)}
            meta={`${data.synonyms.length}語`}
            preview={data.synonyms.join(" ・ ")}
          >
            <ul className="flex flex-wrap gap-1.5 list-none m-0 p-0">
              {data.synonyms.map((s, i) => (
                <li key={i} className="text-sm">
                  {linkedWords[s] ? (
                    <Link
                      href={`/words/${linkedWords[s]}`}
                      prefetch={false}
                      onNavigate={() => requestWordScrollReset(linkedWords[s])}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-green-50 text-green-700 border border-green-200 hover:bg-green-100 hover:border-green-300 transition-all shadow-xs group"
                    >
                      <span className="font-medium">{s}</span>
                      <ArrowUpRight size={12} className="opacity-50 group-hover:opacity-100 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all" />
                    </Link>
                  ) : (
                    <span className="inline-flex items-center px-2 py-1 rounded-sm bg-slate-50 text-slate-600 border border-slate-200">
                      {s}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </WordDetailSection>
        )}

        {data.toeicExamples.length > 0 && (
          <WordDetailSection
            id="word-toeic-examples"
            title="TOEIC例文(AI)"
            accentClassName="bg-purple-500"
            collapsible={shouldCollapseExamples(data.toeicExamples)}
            meta={`${data.toeicExamples.length}例文`}
            preview={data.toeicExamples[0]?.english}
          >
            <div className="flex flex-col gap-2">
              {data.toeicExamples.map((ex, i) => (
                <div key={i} className="bg-slate-50 rounded-lg p-2.5 border border-slate-100">
                  <div className="flex items-start gap-2 mb-2">
                    <button
                      type="button"
                      className="shrink-0 inline-flex min-h-11 min-w-11 items-center justify-center p-1.5 sm:min-h-0 sm:min-w-0 bg-purple-100 hover:bg-purple-200 text-purple-700 rounded-md transition-colors border border-purple-200 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-purple-500"
                      onClick={() => handlePlaySentenceAudio(ex.english, `toeic-${i}`, "en", data.word)}
                      disabled={sentenceAudioLoading === `toeic-${i}`}
                      aria-label="例文を再生"
                    >
                      {sentenceAudioLoading === `toeic-${i}` ? (
                        <Loader2 className="animate-spin" size={14} />
                      ) : (
                        <Volume2 size={14} />
                      )}
                    </button>
                    <p className="text-sm text-slate-900 leading-relaxed font-medium mt-0.5">{ex.english}</p>
                  </div>
                  <div className="flex items-start gap-2 border-t border-slate-200/50 pt-2">
                    <button
                      type="button"
                      className="shrink-0 inline-flex min-h-11 min-w-11 items-center justify-center p-1.5 sm:min-h-0 sm:min-w-0 bg-white hover:bg-slate-50 text-slate-600 rounded-md transition-colors border border-slate-200 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-slate-500"
                      onClick={() => handlePlaySentenceAudio(ex.japanese, `toeic-${i}-ja`, "ja", data.word)}
                      disabled={sentenceAudioLoading === `toeic-${i}-ja`}
                      aria-label="日本語訳を再生"
                    >
                      {sentenceAudioLoading === `toeic-${i}-ja` ? (
                        <Loader2 className="animate-spin" size={14} />
                      ) : (
                        <Volume2 size={14} />
                      )}
                    </button>
                    <p className="text-xs text-slate-600 leading-relaxed mt-0.5">{ex.japanese}</p>
                  </div>
                  <AudioErrorNotice error={audioError} targets={[`toeic-${i}`, `toeic-${i}-ja`]} onRetry={retryAudio} />
                </div>
              ))}
            </div>
          </WordDetailSection>
        )}

        <StudyAdvice level={level} />

        {relatedWords && relatedWords.length > 0 && (
          <WordDetailSection
            id="related-words"
            title="同レベル単語（以下単語の意味覚えていますか）"
            accentClassName="bg-teal-500"
            collapsible={shouldCollapseItems(relatedWords.map((word) => word.term))}
            meta={`${relatedWords.length}語`}
            preview={relatedWords.map((word) => word.term).join(" ・ ")}
          >
            <ul className="flex flex-wrap gap-1.5 list-none m-0 p-0">
              {relatedWords.map((w) => (
                <li key={w.slug}>
                  <Link
                    href={`/words/${w.slug}`}
                    prefetch={false}
                    onNavigate={() => requestWordScrollReset(w.slug)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white text-slate-700 text-sm border border-slate-200 hover:border-blue-300 hover:text-blue-600 hover:shadow-md transition-all shadow-xs group">
                    <span className="font-medium">{w.term}</span>
                    <ArrowUpRight size={12} className="text-slate-400 group-hover:text-blue-500 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-all" />
                  </Link>
                </li>
              ))}
            </ul>
          </WordDetailSection>
        )}
      </div>
    </>
  );
}

type MeaningDetailsProps = {
  audioError: AudioError | null;
  retryAudio: () => void;
  data: WordDetails;
  sentenceAudioLoading: string | null;
  onPlaySentence: (
    text: string,
    id: string,
    language?: string,
    wordSlug?: string,
  ) => Promise<void>;
};

function MeaningDetails({
  audioError,
  retryAudio,
  data,
  sentenceAudioLoading,
  onPlaySentence,
}: MeaningDetailsProps) {
  return (
    <div className="flex flex-col gap-3">
      {data.meanings.map((m, idx) => (
        <div key={idx} className="flex flex-col gap-1.5">
          <div className="flex items-center gap-1.5">
            <span className="px-1.5 py-0.5 rounded-md bg-indigo-50 text-indigo-700 text-xs font-bold border border-indigo-100">
              {m.partOfSpeech}
            </span>
            <span className="text-sm text-slate-900 font-medium">{m.meaning}</span>
          </div>

          {m.detailedMeanings.length > 0 && (
            <div className="pl-1.5 border-l-2 border-slate-100 ml-0.5 flex flex-col gap-3">
              {m.detailedMeanings.map((d) => (
                <div key={d.number} className="pl-2.5 flex flex-col gap-1.5">
                  <div className="flex flex-col gap-0.5">
                    <p className="text-sm text-slate-600 font-medium">
                      <span className="text-slate-400 mr-1.5">#{d.number}</span>
                      {d.definition}
                    </p>
                    {d.grammarPattern && (
                      <p className="text-xs text-slate-400">文型: {d.grammarPattern}</p>
                    )}
                  </div>

                  <div className="bg-white rounded-lg border border-slate-200 p-2.5 shadow-xs">
                    <div className="flex items-start gap-2 mb-2">
                      <button
                        type="button"
                        className="shrink-0 inline-flex min-h-11 min-w-11 items-center justify-center p-1.5 sm:min-h-0 sm:min-w-0 bg-blue-50 hover:bg-blue-100 text-blue-600 rounded-md transition-colors border border-blue-200 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-blue-500"
                        onClick={() =>
                          onPlaySentence(
                            d.example,
                            `meaning-${idx}-detail-${d.number}`,
                            "en",
                            data.word,
                          )
                        }
                        disabled={
                          sentenceAudioLoading === `meaning-${idx}-detail-${d.number}`
                        }
                        aria-label="例文を再生"
                      >
                        {sentenceAudioLoading === `meaning-${idx}-detail-${d.number}` ? (
                          <Loader2 className="animate-spin" size={14} />
                        ) : (
                          <Volume2 size={14} />
                        )}
                      </button>
                      <p className="text-sm text-slate-900 leading-relaxed font-medium mt-0.5">
                        {d.example}
                      </p>
                    </div>
                    <div className="flex items-start gap-2 border-t border-slate-100 pt-2">
                      <button
                        type="button"
                        className="shrink-0 inline-flex min-h-11 min-w-11 items-center justify-center p-1.5 sm:min-h-0 sm:min-w-0 bg-slate-50 hover:bg-slate-100 text-slate-600 rounded-md transition-colors border border-slate-200 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-slate-500"
                        onClick={() =>
                          onPlaySentence(
                            d.exampleJapanese,
                            `meaning-${idx}-detail-${d.number}-ja`,
                            "ja",
                            data.word,
                          )
                        }
                        disabled={
                          sentenceAudioLoading ===
                          `meaning-${idx}-detail-${d.number}-ja`
                        }
                        aria-label="日本語訳を再生"
                      >
                        {sentenceAudioLoading ===
                        `meaning-${idx}-detail-${d.number}-ja` ? (
                          <Loader2 className="animate-spin" size={14} />
                        ) : (
                          <Volume2 size={14} />
                        )}
                      </button>
                      <p className="text-xs text-slate-600 leading-relaxed mt-0.5">
                        {d.exampleJapanese}
                      </p>
                    </div>
                    <AudioErrorNotice error={audioError} targets={[`meaning-${idx}-detail-${d.number}`, `meaning-${idx}-detail-${d.number}-ja`]} onRetry={retryAudio} />
                  </div>

                  <div className="flex flex-wrap gap-1.5 text-xs">
                    <span className="text-slate-400">場面: {d.context}</span>
                    {/* AI-generated frequency labels have no corpus evidence. */}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
