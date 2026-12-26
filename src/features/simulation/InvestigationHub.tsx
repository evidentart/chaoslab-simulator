import { useEffect, useRef } from 'react';
import { investigations, type InvestigationId } from './investigationCatalog.js';

export function InvestigationHub({ focusLesson, onStart, onReturn }: {
  focusLesson: InvestigationId | null;
  onStart: (id: InvestigationId) => void;
  onReturn: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  const buttons = useRef<Partial<Record<InvestigationId, HTMLButtonElement>>>({});
  useEffect(() => {
    if (focusLesson !== null) buttons.current[focusLesson]?.focus();
    else heading.current?.focus();
  }, [focusLesson]);
  return <section className="panel investigation-hub" aria-labelledby="hub-title">
    <h1 id="hub-title" ref={heading} tabIndex={-1}>Investigations</h1>
    <p>Explore guided incidents with evidence and controlled experiments. The simulation sandbox lets you configure your own workload.</p>
    <div className="runner-actions"><button type="button" onClick={onReturn}>Return to simulator</button></div>
    <h2>Recommended path</h2>
    <p>Follow this order or start with any investigation.</p>
    <ol className="investigation-cards">
      {investigations.map(({ id, title, objective }) => <li key={id} className="investigation-card">
        <h3>{title}</h3><p>{objective}</p>
        <div className="runner-actions"><button ref={(element) => { if (element) buttons.current[id] = element; else delete buttons.current[id]; }} type="button" onClick={() => onStart(id)} aria-label={`Start investigation: ${title}`}>Start investigation</button></div>
      </li>)}
    </ol>
  </section>;
}
