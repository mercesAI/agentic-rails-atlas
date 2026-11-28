import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  allAnswered,
  answeredIds,
  camelPieces,
  countLabel,
  listJoin,
  missedQuestions,
  normalizeStored,
  questionDomId,
  quizKey,
  quizMinutes,
  scoreQuiz,
  submitQuiz,
  textRuns,
  type QuizQuestion,
} from '../../../src/components/protocol/lib/quiz';

const { questions } = JSON.parse(
  readFileSync(new URL('../../fixtures/protocol/quiz.json', import.meta.url), 'utf8'),
) as { questions: QuizQuestion[] };

describe('quiz scoring', () => {
  it('uses the atlas:quiz:<slug> key', () => {
    expect(quizKey('x402')).toBe('atlas:quiz:x402');
  });

  it('scores all correct', () => {
    const s = scoreQuiz(questions, { q1: 1, q2: 3, q3: 0 });
    expect(s).toMatchObject({ correct: 3, answered: 3, total: 3, percent: 100 });
  });

  it('scores partial and unanswered questions', () => {
    const s = scoreQuiz(questions, { q1: 1, q2: 0 });
    expect(s.correct).toBe(1);
    expect(s.answered).toBe(2);
    expect(s.percent).toBe(33);
    expect(s.perQuestion.find((p) => p.id === 'q3')).toEqual({ id: 'q3', chosen: null, correct: false });
    expect(allAnswered(questions, { q1: 1, q2: 0 })).toBe(false);
  });

  it('ignores out-of-range and non-integer choices', () => {
    const s = scoreQuiz(questions, { q1: 9, q2: 1.5, q3: -1 });
    expect(s.answered).toBe(0);
    expect(s.correct).toBe(0);
  });

  it('never counts an answer index outside the options as correct', () => {
    const broken: QuizQuestion[] = [{ id: 'b', question: '?', options: ['a', 'b', 'c'], answer: 5, explanation: '' }];
    expect(scoreQuiz(broken, { b: 2 }).correct).toBe(0);
  });

  it('handles an empty quiz', () => {
    expect(scoreQuiz([], {})).toMatchObject({ correct: 0, total: 0, percent: 0 });
  });

  it('stores the submission and keeps the best score', () => {
    const first = submitQuiz(questions, { q1: 1, q2: 3, q3: 0 }, undefined, '2026-10-11');
    expect(first).toMatchObject({ submitted: true, score: 3, total: 3, best: 3, date: '2026-10-11' });
    const second = submitQuiz(questions, { q1: 0, q2: 0, q3: 0 }, first, '2026-10-12');
    expect(second.score).toBe(1);
    expect(second.best).toBe(3);
  });

  it('normalizes stored values and drops unknown ids', () => {
    expect(normalizeStored(null, questions)).toEqual({ answers: {}, submitted: false });
    const n = normalizeStored({ answers: { q1: 1, zz: 2, q2: 'x' }, submitted: true, score: 1 }, questions);
    expect(n.answers).toEqual({ q1: 1 });
    expect(n.submitted).toBe(true);
    expect(n.score).toBe(1);
  });
});

describe('quiz review helpers', () => {
  it('lists the answered and the missed questions in quiz order', () => {
    expect([...answeredIds(questions, { q1: 1, q3: 2 })]).toEqual(['q1', 'q3']);
    expect(missedQuestions(questions, { q1: 1, q2: 0, q3: 0 }).map((q) => q.id)).toEqual(['q2']);
    expect(missedQuestions(questions, {}).map((q) => q.id)).toEqual(['q1', 'q2', 'q3']);
  });

  it('gives each question a stable element id', () => {
    expect(questionDomId('x402', 'x402-q1')).toBe('quiz-x402-x402-q1');
  });
});

describe('section lead lines', () => {
  it('counts with the right noun form', () => {
    expect(countLabel(1, 'snippet')).toBe('1 snippet');
    expect(countLabel(5, 'snippet')).toBe('5 snippets');
    expect(countLabel(0, 'local lab')).toBe('0 local labs');
    expect(countLabel(2, 'entry', 'entries')).toBe('2 entries');
  });

  it('joins lists in plain English', () => {
    expect(listJoin([])).toBe('');
    expect(listJoin(['TypeScript'])).toBe('TypeScript');
    expect(listJoin(['TypeScript', 'Python'])).toBe('TypeScript and Python');
    expect(listJoin(['Bash', 'Python', 'TypeScript'])).toBe('Bash, Python and TypeScript');
  });

  it('estimates the quiz time from the number of questions', () => {
    expect(quizMinutes(10)).toBe(3);
    expect(quizMinutes(1)).toBe(1);
    expect(quizMinutes(0)).toBe(1);
  });
});

describe('quiz text runs', () => {
  const join = (runs: ReturnType<typeof textRuns>) => runs.map((r) => ('date' in r ? r.date : r.pieces.join(''))).join('');

  it('keeps the text unchanged when joined', () => {
    const text = 'Merged on 2026-11-12 into feat/auth-capture-card, see invalid_exact_evm_payload_recipient_mismatch.';
    expect(join(textRuns(text))).toBe(text);
  });

  it('marks dates and breaks long identifiers between their parts', () => {
    const runs = textRuns('Since 2026-11-19 the reason is invalid_exact_evm_payload_recipient_mismatch');
    expect(runs[1]).toEqual({ date: '2026-11-19' });
    const last = runs[2];
    expect(last && 'pieces' in last && last.pieces.length).toBeGreaterThan(1);
    expect(last && 'pieces' in last && last.pieces.every((p) => !/^_/.test(p))).toBe(true);
  });

  it('leaves short text whole', () => {
    expect(textRuns('X-PAYMENT')).toEqual([{ pieces: ['X-PAYMENT'] }]);
  });
});

describe('camelCase break points', () => {
  it('splits long camelCase words between their words only', () => {
    expect(camelPieces('the agenticPaymentContainer field')).toEqual(['the agentic', 'Payment', 'Container field']);
    expect(camelPieces('wrapFetch')).toEqual(['wrapFetch']);
    expect(camelPieces('PAYMENT-SIGNATURE')).toEqual(['PAYMENT-SIGNATURE']);
    expect(camelPieces('x402Support and TREXImplementationAuthority').join('')).toBe('x402Support and TREXImplementationAuthority');
  });
});
