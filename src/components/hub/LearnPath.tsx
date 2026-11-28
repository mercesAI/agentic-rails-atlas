import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { getJSON, setJSON } from '../../lib/storage';
import Quiz from '../islands/Quiz';
import { quizKey, type QuizQuestion } from '../protocol/lib/quiz';
import {
  LEARN_KEY,
  formatMinutes,
  gatePassed,
  levelMinutes,
  levelStatus,
  normalizeProgress,
  quizBest,
  toggleItem,
  type LearnLevel,
  type LearnProgress,
} from './lib/learn';

interface Props {
  levels: LearnLevel[];
  quizzes: Record<string, QuizQuestion[]>;
}

function readBest(levels: LearnLevel[]): Record<string, number | undefined> {
  const out: Record<string, number | undefined> = {};
  for (const l of levels) for (const g of l.gates) out[g.slug] = quizBest(getJSON<unknown>(quizKey(g.slug), null));
  return out;
}

/** A progress ring as a CSS custom property (the ring is drawn by hub.css from --learn-p, 0 to 100). */
const ring = (percent: number): CSSProperties => ({ '--learn-p': percent }) as CSSProperties;

/**
 * Five-level learning path. Checklist state is stored in atlas:learn; quiz
 * gates reuse each protocol's self-test (the same Quiz island and the same
 * atlas:quiz:<slug> record as the protocol page). Everything stays local.
 * Levels sit on a path of numbered nodes, each a ring that fills with the
 * level's progress; a quiz opens inside its own gate row and takes focus.
 */
export default function LearnPath({ levels, quizzes }: Props) {
  const [progress, setProgress] = useState<LearnProgress>({ checked: [] });
  const [best, setBest] = useState<Record<string, number | undefined>>({});
  const [openQuiz, setOpenQuiz] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const quizHeading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const refresh = () => {
      setProgress(normalizeProgress(getJSON<unknown>(LEARN_KEY, null)));
      setBest(readBest(levels));
    };
    refresh();
    document.addEventListener('atlas:quiz', refresh);
    window.addEventListener('storage', refresh);
    return () => {
      document.removeEventListener('atlas:quiz', refresh);
      window.removeEventListener('storage', refresh);
    };
  }, [levels]);

  // A quiz that opens moves focus to its heading, inside the gate row that opened it.
  useEffect(() => {
    if (openQuiz) quizHeading.current?.focus({ preventScroll: false });
  }, [openQuiz]);

  const onToggle = (id: string) => {
    const next = toggleItem(normalizeProgress(getJSON<unknown>(LEARN_KEY, null)), id, new Date().toISOString());
    setProgress(next);
    setJSON(LEARN_KEY, next);
  };

  const resetAll = () => {
    const next: LearnProgress = { checked: [], updated: new Date().toISOString() };
    setProgress(next);
    setJSON(LEARN_KEY, next);
    setStatus('Checklist cleared. Quiz results stay with each protocol page.');
  };

  const statuses = levels.map((l) => levelStatus(l, progress, best));
  const units = statuses.reduce((s, x) => s + x.total + x.gatesTotal, 0);
  const doneUnits = statuses.reduce((s, x) => s + x.done + x.gatesPassed, 0);
  const percent = units ? Math.round((doneUnits / units) * 100) : 0;

  return (
    <div className="learn" data-no-copy-link="">
      <div className="learn__overall">
        <span className="learn-ring learn-ring--overall" style={ring(percent)} aria-hidden="true">
          <span>{percent}%</span>
        </span>
        <div className="learn__overall-text">
          <strong>
            {percent}% complete ({doneUnits} of {units} steps)
          </strong>
          <span className="learn__saved">Progress is saved in this browser only.</span>
        </div>
        <nav className="learn-toc" aria-label="Levels">
          <ol>
            {levels.map((level, li) => {
              const st = statuses[li]!;
              return (
                <li key={level.id}>
                  <a href={`#level-${level.n}`} data-complete={st.complete || undefined}>
                    <span className="learn-ring learn-ring--sm" style={ring(st.percent)} aria-hidden="true">
                      <span>{level.n}</span>
                    </span>
                    <span className="learn-toc__title">{level.title}</span>
                    <span className="learn-toc__count">
                      {st.done + st.gatesPassed}/{st.total + st.gatesTotal}
                      <span className="sr-only"> done</span>
                    </span>
                  </a>
                </li>
              );
            })}
          </ol>
        </nav>
        <button type="button" className="btn btn--ghost btn--sm learn__clear" onClick={resetAll}>
          Clear checklist
        </button>
        <span className="sr-only" role="status">
          {status}
        </span>
      </div>

      <div className="learn-path">
        {levels.map((level, li) => {
          const st = statuses[li]!;
          return (
            <section
              key={level.id}
              id={`level-${level.n}`}
              className="learn-level"
              data-complete={st.complete || undefined}
              aria-labelledby={`level-${level.n}-h`}
            >
              <span className="learn-ring learn-level__node" style={ring(st.percent)} aria-hidden="true">
                <span>{level.n}</span>
              </span>
              <div className="learn-level__body">
                <header className="learn-level__head">
                  {/* The node shows the number; the words stay for assistive technology. */}
                  <span className="sr-only">Level {level.n}</span>
                  <h2 id={`level-${level.n}-h`}>{level.title}</h2>
                  <span className="learn-level__meta">
                    About {formatMinutes(levelMinutes(level))}. {st.done} of {st.total} done
                    {st.gatesTotal > 0 && `, ${st.gatesPassed} of ${st.gatesTotal} gates passed`}
                    {st.complete && '. Level complete'}.
                  </span>
                </header>
                <p className="learn-level__summary">{level.summary}</p>
                <ul className="learn-list">
                  {level.items.map((item) => {
                    const id = `learn-${item.id}`;
                    const done = progress.checked.includes(item.id);
                    return (
                      <li key={item.id} className="learn-item" data-done={done || undefined}>
                        <input type="checkbox" className="learn-check" id={id} checked={done} onChange={() => onToggle(item.id)} />
                        <label className="sr-only" htmlFor={id}>
                          Done: {item.label}
                        </label>
                        <span className="learn-item__text">
                          {item.href ? (
                            <a className="learn-item__link" href={item.href}>
                              {item.label}
                            </a>
                          ) : (
                            <span className="learn-item__link">{item.label}</span>
                          )}
                          {item.note && <span className="learn-item__note">For example: {item.note}</span>}
                        </span>
                        <span className="learn-item__lead" aria-hidden="true"></span>
                        <span className="learn-item__time">{item.minutes} min</span>
                      </li>
                    );
                  })}
                </ul>
                {level.gates.length > 0 && (
                  <div className="learn-gates-wrap">
                    <h3 className="learn-gates__h">Quiz gates</h3>
                    <ul className="learn-gates">
                      {level.gates.map((g) => {
                        const b = best[g.slug];
                        const passed = gatePassed(g, b);
                        const open = openQuiz === g.slug && Boolean(quizzes[g.slug]);
                        return (
                          <li key={g.slug} className="learn-gate" data-passed={passed || undefined} data-open={open || undefined}>
                            <div className="learn-gate__row">
                              <span className="learn-gate__mark" aria-hidden="true"></span>
                              <span className="learn-gate__name">{g.name}</span>
                              <span className="learn-gate__state">
                                {passed ? 'Passed' : 'Not passed yet'}
                                {typeof b === 'number' ? `, best ${b} of ${g.total}` : ''}. Pass mark {g.pass} of {g.total}.
                              </span>
                              <span className="learn-gate__actions">
                                {quizzes[g.slug] && (
                                  <button
                                    type="button"
                                    className={open ? 'btn btn--sm' : 'btn btn--primary btn--sm'}
                                    aria-expanded={open}
                                    aria-controls={open ? `quiz-${g.slug}` : undefined}
                                    onClick={() => setOpenQuiz(open ? null : g.slug)}
                                  >
                                    {open ? 'Close quiz' : 'Take the quiz here'}
                                  </button>
                                )}
                                <a className="learn-gate__page" href={`/p/${g.slug}/#s-self-test`}>
                                  On the {g.name} page<span className="sr-only"> (self-test section)</span>
                                </a>
                              </span>
                            </div>
                            {open && (
                              <div className="learn-quiz" id={`quiz-${g.slug}`}>
                                <h4 className="learn-quiz__h" tabIndex={-1} ref={quizHeading}>
                                  {g.name} self-test
                                </h4>
                                <Quiz key={g.slug} slug={g.slug} questions={quizzes[g.slug]!} />
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}
                {level.pending && <p className="learn-pending">{level.pending}</p>}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
