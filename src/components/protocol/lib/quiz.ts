/**
 * Quiz scoring and the stored result shape for `atlas:quiz:<slug>`, plus the small count helpers that the lead
 * lines of sections N to T use (every count there is computed from the data). Pure, unit tested.
 */
import type { QuizItem } from '../../../lib/schemas';
import { breakParts } from '../../../lib/break-points';

export type QuizQuestion = Pick<QuizItem, 'id' | 'question' | 'options' | 'answer' | 'explanation'> & {
  claimIds?: string[];
};

/** Chosen option index per question id. */
export type QuizAnswers = Record<string, number>;

export interface QuizStored {
  answers: QuizAnswers;
  submitted: boolean;
  score?: number;
  total?: number;
  /** YYYY-MM-DD of the last submission. */
  date?: string;
  /** Best score seen across attempts. */
  best?: number;
}

export interface QuizScore {
  correct: number;
  answered: number;
  total: number;
  percent: number;
  perQuestion: { id: string; chosen: number | null; correct: boolean }[];
}

export const quizKey = (slug: string): string => `atlas:quiz:${slug}`;

/** A question counts as correct only when its chosen index equals a valid `answer`. */
export function scoreQuiz(questions: readonly QuizQuestion[], answers: QuizAnswers): QuizScore {
  const perQuestion = questions.map((q) => {
    const raw = answers[q.id];
    const chosen = typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 && raw < q.options.length ? raw : null;
    const validAnswer = q.answer >= 0 && q.answer < q.options.length;
    return { id: q.id, chosen, correct: chosen !== null && validAnswer && chosen === q.answer };
  });
  const correct = perQuestion.filter((p) => p.correct).length;
  const answered = perQuestion.filter((p) => p.chosen !== null).length;
  const total = questions.length;
  return { correct, answered, total, percent: total ? Math.round((correct / total) * 100) : 0, perQuestion };
}

export function allAnswered(questions: readonly QuizQuestion[], answers: QuizAnswers): boolean {
  return scoreQuiz(questions, answers).answered === questions.length;
}

/** Parses whatever is stored, dropping unknown question ids and invalid values. */
export function normalizeStored(raw: unknown, questions: readonly QuizQuestion[]): QuizStored {
  const empty: QuizStored = { answers: {}, submitted: false };
  if (!raw || typeof raw !== 'object') return empty;
  const r = raw as Partial<QuizStored>;
  const ids = new Set(questions.map((q) => q.id));
  const answers: QuizAnswers = {};
  if (r.answers && typeof r.answers === 'object') {
    for (const [k, v] of Object.entries(r.answers)) if (ids.has(k) && typeof v === 'number') answers[k] = v;
  }
  return {
    answers,
    submitted: Boolean(r.submitted),
    score: typeof r.score === 'number' ? r.score : undefined,
    total: typeof r.total === 'number' ? r.total : undefined,
    date: typeof r.date === 'string' ? r.date : undefined,
    best: typeof r.best === 'number' ? r.best : undefined,
  };
}

/** Questions answered so far, for the progress line ("3 of 10 answered"). */
export function answeredIds(questions: readonly QuizQuestion[], answers: QuizAnswers): Set<string> {
  const s = scoreQuiz(questions, answers);
  return new Set(s.perQuestion.filter((p) => p.chosen !== null).map((p) => p.id));
}

/** The questions answered wrongly in a scored attempt, in quiz order (links back from the result card). */
export function missedQuestions(questions: readonly QuizQuestion[], answers: QuizAnswers): QuizQuestion[] {
  const s = scoreQuiz(questions, answers);
  return questions.filter((_, i) => !s.perQuestion[i]?.correct);
}

/** Element id of one question, so the section lead and the result card can link to it. */
export const questionDomId = (slug: string, id: string): string => `quiz-${slug}-${id}`;

/**
 * Text of a question, an option or a card as runs: a YYYY-MM-DD date (rendered as a <time> that never breaks at its
 * hyphens) or plain text split into pieces with a break opportunity between them (lib/break-points.ts), so a long
 * identifier wraps between its parts instead of inside one. Joining every run gives the text back.
 */
export type TextRun = { date: string } | { pieces: string[] };
export function textRuns(text: string): TextRun[] {
  return text
    .split(/(\d{4}-\d{2}-\d{2})/)
    .map((part, i): TextRun => (i % 2 === 1 ? { date: part } : { pieces: breakParts(part).flatMap(camelPieces) }))
    .filter((run) => 'date' in run || run.pieces.join('') !== '');
}

/** A camelCase identifier at least this long (agenticPaymentContainer) may wrap between its words on a phone. */
const CAMEL_MIN = 20;

/** Splits `piece` before each inner capital of its long camelCase words; joined, the parts give `piece` back. */
export function camelPieces(piece: string): string[] {
  const out: string[] = [];
  let last = 0;
  for (const word of piece.matchAll(new RegExp(`[A-Za-z0-9]{${CAMEL_MIN},}`, 'g'))) {
    for (const hump of word[0].matchAll(/[a-z0-9](?=[A-Z][a-z])/g)) {
      const at = (word.index ?? 0) + (hump.index ?? 0) + 1;
      out.push(piece.slice(last, at));
      last = at;
    }
  }
  out.push(piece.slice(last));
  return out;
}

// ---------------------------------------------------------------- lead lines of sections N to T

/** Seconds a reader needs per question, for the "about n minutes" estimate in the self-test lead. */
export const SECONDS_PER_QUESTION = 18;

/** Minutes for a quiz of `count` questions, rounded, at least 1. */
export function quizMinutes(count: number): number {
  return Math.max(1, Math.round((count * SECONDS_PER_QUESTION) / 60));
}

/** "1 snippet", "5 snippets"; `plural` for irregular words. */
export function countLabel(n: number, singular: string, plural = `${singular}s`): string {
  return `${n} ${n === 1 ? singular : plural}`;
}

/** "A", "A and B", "A, B and C". */
export function listJoin(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/** The stored value after a submission. */
export function submitQuiz(
  questions: readonly QuizQuestion[],
  answers: QuizAnswers,
  previous: QuizStored | undefined,
  date: string,
): QuizStored {
  const s = scoreQuiz(questions, answers);
  return {
    answers,
    submitted: true,
    score: s.correct,
    total: s.total,
    date,
    best: Math.max(previous?.best ?? 0, s.correct),
  };
}
