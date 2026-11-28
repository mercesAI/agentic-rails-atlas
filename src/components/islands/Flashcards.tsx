import { Fragment, useEffect, useMemo, useState, type KeyboardEvent } from 'react';
import { getJSON, setJSON } from '../../lib/storage';
import { textRuns } from '../protocol/lib/quiz';

interface Card {
  id: string;
  front: string;
  back: string;
}

interface Props {
  slug: string;
  cards: Card[];
}

interface Stored {
  known: string[];
}

export const cardsKey = (slug: string): string => `atlas:cards:${slug}`;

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

function Arrow({ back = false }: { back?: boolean }) {
  return (
    <svg className="fc__arrow" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <path d={back ? 'M10 3.5 5.5 8l4.5 4.5' : 'm6 3.5 4.5 4.5L6 12.5'} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * Flip cards: the whole card is a button that turns over (a 3D turn, none under reduced motion) between the prompt
 * and the answer; arrow keys on the card move between cards. "Got it" marks a card known and "Again" keeps it in
 * play, and both move on; progress dots show the deck. Progress is stored in atlas:cards:<slug>.
 */
export default function Flashcards({ slug, cards }: Props) {
  const key = cardsKey(slug);
  const [known, setKnown] = useState<Set<string>>(new Set());
  const [onlyUnknown, setOnlyUnknown] = useState(false);
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [said, setSaid] = useState('');

  useEffect(() => {
    const raw = getJSON<Stored | null>(key, null);
    const ids = new Set(cards.map((c) => c.id));
    const list = Array.isArray(raw?.known) ? raw.known.filter((id): id is string => typeof id === 'string' && ids.has(id)) : [];
    setKnown(new Set(list));
  }, [key, cards]);

  const deck = useMemo(() => (onlyUnknown ? cards.filter((c) => !known.has(c.id)) : cards), [cards, known, onlyUnknown]);
  const safeIndex = deck.length ? Math.min(index, deck.length - 1) : 0;
  const card = deck[safeIndex];

  const show = (i: number, list: Card[] = deck) => {
    setIndex(i);
    setFlipped(false);
    const c = list[i];
    if (c) setSaid(`Card ${i + 1} of ${list.length}. ${c.front}`);
  };

  const go = (delta: number) => {
    if (!deck.length) return;
    show((safeIndex + delta + deck.length) % deck.length);
  };

  const flip = () => {
    if (!card) return;
    const next = !flipped;
    setFlipped(next);
    setSaid(next ? `Answer: ${card.back}` : `Prompt: ${card.front}`);
  };

  const store = (next: Set<string>) => {
    setKnown(next);
    setJSON(key, { known: [...next] } satisfies Stored);
  };

  /** Got it (known) or Again (not yet), then the next card of the deck as it is after the change. */
  const rate = (isKnown: boolean) => {
    if (!card) return;
    const next = new Set(known);
    if (isKnown) next.add(card.id);
    else next.delete(card.id);
    store(next);
    const nextDeck = onlyUnknown ? cards.filter((c) => !next.has(c.id)) : cards;
    if (!nextDeck.length) {
      setIndex(0);
      setFlipped(false);
      setSaid('Every card is marked known.');
      return;
    }
    // A card that leaves the filtered deck frees its place for the next one; otherwise move one on.
    const at = nextDeck.findIndex((c) => c.id === card.id);
    show(at === -1 ? safeIndex % nextDeck.length : (at + 1) % nextDeck.length, nextDeck);
  };

  const reset = () => {
    store(new Set());
    setOnlyUnknown(false);
    setIndex(0);
    setFlipped(false);
    setSaid('Card progress cleared.');
  };

  const onCardKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      go(e.key === 'ArrowRight' ? 1 : -1);
    }
  };

  const isKnown = card ? known.has(card.id) : false;

  return (
    <div className="fc">
      <div className="fc__bar">
        <p className="fc__count">
          <strong>{known.size} of {cards.length}</strong> known
          {deck.length > 0 && (
            <span className="fc__pos">
              Card {safeIndex + 1} of {deck.length}
            </span>
          )}
        </p>
        <button
          type="button"
          className="toggle-chip fc__filter"
          aria-pressed={onlyUnknown}
          onClick={() => {
            setOnlyUnknown(!onlyUnknown);
            setIndex(0);
            setFlipped(false);
          }}
        >
          <span className="toggle-chip__check" aria-hidden="true" />
          Only cards not yet known
        </button>
      </div>
      {card ? (
        <>
          <div className="fc__stage">
            <button
              type="button"
              className="fc__card"
              aria-expanded={flipped}
              aria-keyshortcuts="ArrowLeft ArrowRight"
              onClick={flip}
              onKeyDown={onCardKey}
              data-known={isKnown ? 'true' : undefined}
            >
              <span className="fc__inner" data-flipped={flipped ? 'true' : undefined}>
                <span className="fc__face fc__face--front" aria-hidden={flipped}>
                  <span className="fc__side">
                    Prompt
                    {isKnown && <span className="fc__known">Known</span>}
                  </span>
                  <span className="fc__text fc__text--front">
                    <Rich text={card.front} />
                  </span>
                  <span className="fc__hint" aria-hidden="true">
                    Select the card to turn it over
                  </span>
                </span>
                <span className="fc__face fc__face--back" aria-hidden={!flipped}>
                  <span className="fc__side">
                    Answer
                    {isKnown && <span className="fc__known">Known</span>}
                  </span>
                  <span className="fc__text">
                    <Rich text={card.back} />
                  </span>
                </span>
              </span>
            </button>
          </div>
          <div className="fc__actions">
            <button type="button" className="btn btn--primary fc__flip" onClick={flip}>
              Flip
            </button>
            <button type="button" className="btn fc__rate" onClick={() => rate(true)}>
              Got it
            </button>
            <button type="button" className="btn fc__rate" onClick={() => rate(false)}>
              Again
            </button>
          </div>
          <div className="fc__travel">
            <button type="button" className="fc__nav" aria-label="Previous card" onClick={() => go(-1)}>
              <Arrow back />
            </button>
            <ol className="fc__dots" aria-hidden="true">
              {deck.map((c, i) => (
                <li key={c.id} className="fc__dot" data-known={known.has(c.id) ? 'true' : undefined} data-current={i === safeIndex ? 'true' : undefined} />
              ))}
            </ol>
            <button type="button" className="fc__nav" aria-label="Next card" onClick={() => go(1)}>
              <Arrow />
            </button>
          </div>
        </>
      ) : (
        <p className="fc__done">Every card is marked known.</p>
      )}
      <p className="sr-only" aria-live="polite">
        {said}
      </p>
      {known.size > 0 && (
        <button type="button" className="link-btn fc__reset" onClick={reset}>
          Reset card progress
        </button>
      )}
    </div>
  );
}
