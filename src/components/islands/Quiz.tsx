import { Fragment, useEffect, useRef, useState } from 'react';
import { getJSON, setJSON } from '../../lib/storage';
import { fragmentId } from '../../lib/url-fragment';
import {
  allAnswered,
  missedQuestions,
  normalizeStored,
  questionDomId,
  quizKey,
  scoreQuiz,
  submitQuiz,
  textRuns,
  type QuizAnswers,
  type QuizQuestion,
  type QuizStored,
} from '../protocol/lib/quiz';

interface Props {
  slug: string;
  questions: QuizQuestion[];
}

const LETTERS = ['A', 'B', 'C', 'D', 'E'];
/** Options this short (characters) sit two to a row where the quiz is wide enough (quiz.css); at most two lines each. */
const SHORT_OPTION = 44;
const today = () => new Date().toISOString().slice(0, 10);

/** Text with dates kept whole and break opportunities inside long identifiers. */
function Rich({ text }: { text: string }) {
  return (
    <>
      {textRuns(text).map((run, i) =>
        'date' in run ? (
          <time key={i} dateTime={run.date}>
            {run.date}
          </time>
        ) : (
          <Fragment key={i}>
            {run.pieces.map((p, j) => (
              <Fragment key={j}>
                {j > 0 && <wbr />}
                {p}
              </Fragment>
            ))}
          </Fragment>
        ),
      )}
    </>
  );
}

function Check() {
  return (
    <svg className="quiz__icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path d="m3.5 8.5 3 3 6-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Cross() {
  return (
    <svg className="quiz__icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path d="m4.5 4.5 7 7m0-7-7 7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

/** The score as a ring inside a rim with one tick per question (the reading progress ring's language). */
function ScoreRing({ correct, total }: { correct: number; total: number }) {
  const size = 88;
  const mid = size / 2;
  const rim = mid - 0.5;
  const r = mid - 9;
  const c = 2 * Math.PI * r;
  const ratio = total > 0 ? correct / total : 0;
  const f = (v: number) => Math.round(v * 100) / 100;
  const ticks = Array.from({ length: total }, (_, i) => {
    const a = (i / total) * 2 * Math.PI - Math.PI / 2;
    return `M${f(mid + rim * Math.cos(a))} ${f(mid + rim * Math.sin(a))}L${f(mid + (rim - 4) * Math.cos(a))} ${f(mid + (rim - 4) * Math.sin(a))}`;
  }).join('');
  return (
    <svg className="quiz__ring" width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true" focusable="false">
      <path className="quiz__ring-ticks" d={ticks} />
      <circle className="quiz__ring-track" cx={mid} cy={mid} r={r} fill="none" strokeWidth={5} />
      {ratio > 0 && (
        <circle
          className="quiz__ring-arc"
          cx={mid}
          cy={mid}
          r={r}
          fill="none"
          strokeWidth={5}
          strokeLinecap="round"
          strokeDasharray={`${c * ratio} ${c}`}
          transform={`rotate(-90 ${mid} ${mid})`}
        />
      )}
      <text className="quiz__ring-value" x={mid} y={mid} textAnchor="middle" dominantBaseline="central">
        {correct}/{total}
      </text>
    </svg>
  );
}

/**
 * Ten multiple-choice questions with explanations. By default one question shows at a time, with Previous and
 * Next; "Show all questions" lists them all (without scripting every question shows). Each question is a card:
 * "Question 5 of 10" above the question, options as large cards with a lettered ring. After "Check answers" the
 * right answer and a wrong pick carry a tint, an icon and a text mark, the explanation eases in, and a result card
 * shows the score ring and links back to the missed questions.
 * Answers and scores are stored in atlas:quiz:<slug>. Also placed on /learn/ (the same markup and class hooks).
 */
export default function Quiz({ slug, questions }: Props) {
  const key = quizKey(slug);
  const [stored, setStored] = useState<QuizStored>({ answers: {}, submitted: false });
  const [message, setMessage] = useState('');
  const [said, setSaid] = useState('');
  const [view, setView] = useState<'one' | 'all'>('one');
  const [current, setCurrent] = useState(0);
  /** Set once the island has read the fragment: from then on only the current question shows (quiz.css). */
  const [ready, setReady] = useState(false);
  const [focusTarget, setFocusTarget] = useState<'result' | number | null>(null);
  const resultRef = useRef<HTMLParagraphElement>(null);
  const cardRefs = useRef<(HTMLLIElement | null)[]>([]);
  const total = questions.length;

  useEffect(() => {
    setStored(normalizeStored(getJSON<unknown>(key, null), questions));
    // A link to one question (#quiz-<slug>-<id>) opens the quiz at that question.
    const target = fragmentId(location.hash);
    const at = questions.findIndex((q) => questionDomId(slug, q.id) === target);
    if (at > 0) setCurrent(at);
    setReady(true);
  }, [key, questions, slug]);

  // Focus moves once the element it goes to is shown.
  useEffect(() => {
    if (focusTarget === null) return;
    if (focusTarget === 'result') resultRef.current?.focus();
    else cardRefs.current[focusTarget]?.focus();
    setFocusTarget(null);
  }, [focusTarget]);

  const save = (next: QuizStored) => {
    setStored(next);
    setJSON(key, next);
    document.dispatchEvent(new CustomEvent('atlas:quiz', { detail: { slug } }));
  };

  const goTo = (i: number, focus = false) => {
    const n = Math.max(0, Math.min(total - 1, i));
    setCurrent(n);
    setSaid(`Question ${n + 1} of ${total}`);
    if (focus) setFocusTarget(n);
  };

  const choose = (id: string, i: number) => {
    if (stored.submitted) return;
    const answers: QuizAnswers = { ...stored.answers, [id]: i };
    save({ ...stored, answers });
    if (message) setMessage('');
  };

  const submit = () => {
    if (!allAnswered(questions, stored.answers)) {
      const s = scoreQuiz(questions, stored.answers);
      setMessage(`Answer every question first (${total - s.answered} left).`);
      // One question at a time: the first question still open comes up.
      const open = s.perQuestion.findIndex((p) => p.chosen === null);
      if (view === 'one' && open >= 0) goTo(open, true);
      return;
    }
    const next = submitQuiz(questions, stored.answers, stored, today());
    save(next);
    setFocusTarget('result');
    setMessage(`You scored ${next.score} of ${next.total}.`);
  };

  const retake = () => {
    save({ answers: {}, submitted: false, best: stored.best, date: stored.date });
    setMessage('Answers cleared. Your best score is kept.');
    goTo(0, true);
  };

  const score = scoreQuiz(questions, stored.answers);
  const missed = stored.submitted ? missedQuestions(questions, stored.answers) : [];
  const one = view === 'one';

  return (
    <div className="quiz" id={`quiz-${slug}`} data-view={view} data-ready={ready ? '' : undefined} data-submitted={stored.submitted ? '' : undefined}>
      <div className="quiz__head">
        <p className="quiz__status">
          {stored.submitted ? (
            <strong>
              Score {score.correct} of {total}
            </strong>
          ) : (
            <>
              <strong>
                {score.answered} of {total}
              </strong>{' '}
              answered
            </>
          )}
          {typeof stored.best === 'number' && <span className="quiz__best">Best {stored.best} of {total}</span>}
        </p>
        <button type="button" className="toggle-chip quiz__view" aria-pressed={!one} onClick={() => setView(one ? 'all' : 'one')}>
          <span className="toggle-chip__check" aria-hidden="true" />
          Show all questions
        </button>
        <ol className="quiz__ticks" aria-hidden="true">
          {questions.map((q, qi) => {
            const p = score.perQuestion[qi];
            const state = stored.submitted ? (p?.correct ? 'right' : 'wrong') : p?.chosen !== null && p?.chosen !== undefined ? 'answered' : undefined;
            return <li key={q.id} className="quiz__tick" data-state={state} data-current={one && qi === current ? 'true' : undefined} />;
          })}
        </ol>
      </div>
      <ol className="quiz__list">
        {questions.map((q, qi) => {
          const chosen = stored.answers[q.id];
          const result = score.perQuestion[qi];
          const short = q.options.every((o) => o.length <= SHORT_OPTION);
          const verdict = stored.submitted ? (result?.correct ? 'right' : 'wrong') : undefined;
          return (
            <li
              key={q.id}
              id={questionDomId(slug, q.id)}
              ref={(el) => {
                cardRefs.current[qi] = el;
              }}
              className="quiz__item"
              data-result={verdict}
              data-current={qi === current ? 'true' : undefined}
              tabIndex={-1}
            >
              <fieldset>
                <legend>
                  <span className="quiz__qn">
                    Question {qi + 1} of {total}
                    {verdict && (
                      <span className="quiz__verdict" data-result={verdict}>
                        {verdict === 'right' ? <Check /> : <Cross />}
                        {verdict === 'right' ? 'Right' : 'Not quite'}
                      </span>
                    )}
                  </span>
                  <span className="quiz__question">
                    <Rich text={q.question} />
                  </span>
                </legend>
                <div className="quiz__options" data-cols={short && !stored.submitted ? '2' : undefined}>
                  {q.options.map((opt, oi) => {
                    const isAnswer = stored.submitted && oi === q.answer;
                    const isWrongPick = stored.submitted && chosen === oi && oi !== q.answer;
                    const state = isAnswer ? 'answer' : isWrongPick ? 'wrong' : stored.submitted ? 'other' : chosen === oi ? 'chosen' : undefined;
                    return (
                      <label key={oi} className="quiz__option" data-state={state} data-answer={isAnswer ? 'true' : undefined} data-wrong={isWrongPick ? 'true' : undefined}>
                        <input
                          className="quiz__input"
                          type="radio"
                          name={`quiz-${slug}-${q.id}`}
                          value={oi}
                          checked={chosen === oi}
                          disabled={stored.submitted}
                          onChange={() => choose(q.id, oi)}
                        />
                        <span className="quiz__letter" aria-hidden="true">
                          {isAnswer ? <Check /> : isWrongPick ? <Cross /> : LETTERS[oi]}
                        </span>
                        <span className="quiz__text">
                          <Rich text={opt} />
                        </span>
                        {isAnswer && <span className="quiz__mark">Correct answer</span>}
                        {isWrongPick && <span className="quiz__mark">Your answer</span>}
                      </label>
                    );
                  })}
                </div>
                {stored.submitted && (
                  <p className="quiz__explain" data-result={verdict}>
                    <strong>{result?.correct ? 'Right.' : 'Not quite.'}</strong> <Rich text={q.explanation} />
                  </p>
                )}
              </fieldset>
            </li>
          );
        })}
      </ol>
      <div className="quiz__actions">
        {one && (
          <span className="quiz__steps">
            <button type="button" className="btn quiz__step" aria-disabled={current === 0} onClick={() => current > 0 && goTo(current - 1)}>
              <span className="quiz__step-arrow" aria-hidden="true">
                {'←'}
              </span>
              Previous<span className="sr-only"> question</span>
            </button>
            <button type="button" className="btn quiz__step" aria-disabled={current === total - 1} onClick={() => current < total - 1 && goTo(current + 1)}>
              Next<span className="sr-only"> question</span>
              <span className="quiz__step-arrow" aria-hidden="true">
                {'→'}
              </span>
            </button>
          </span>
        )}
        {!stored.submitted && (
          <button type="button" className="btn btn--primary quiz__check" onClick={submit}>
            Check answers
          </button>
        )}
      </div>
      {stored.submitted && (
        <div className="quiz__result">
          <ScoreRing correct={score.correct} total={total} />
          <div className="quiz__result-body">
            <p className="quiz__result-title" ref={resultRef} tabIndex={-1}>
              You scored {score.correct} of {total}
            </p>
            {typeof stored.best === 'number' && (
              <p className="quiz__result-best">
                Best {stored.best} of {total}
                {stored.date && (
                  <>
                    , last taken <time dateTime={stored.date}>{stored.date}</time>
                  </>
                )}
              </p>
            )}
            {missed.length > 0 ? (
              <>
                <p className="quiz__result-lead">Go back to the ones you missed:</p>
                <ul className="quiz__missed">
                  {missed.map((q) => {
                    const i = questions.indexOf(q);
                    return (
                      <li key={q.id}>
                        <a
                          href={`#${questionDomId(slug, q.id)}`}
                          onClick={(e) => {
                            if (!one) return;
                            e.preventDefault();
                            goTo(i, true);
                          }}
                        >
                          <span className="quiz__missed-n">Question {i + 1}</span> <Rich text={q.question} />
                        </a>
                      </li>
                    );
                  })}
                </ul>
              </>
            ) : (
              <p className="quiz__result-lead">Every answer is right.</p>
            )}
            <div className="quiz__actions">
              <button type="button" className="btn" onClick={retake}>
                Retake the quiz
              </button>
            </div>
          </div>
        </div>
      )}
      <p className="quiz__message" role="status">
        {message}
      </p>
      <p className="sr-only" aria-live="polite">
        {said}
      </p>
    </div>
  );
}
