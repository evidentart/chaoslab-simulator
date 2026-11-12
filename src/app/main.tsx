import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { SimulationPanel } from '../features/simulation/SimulationPanel.js';
import logo from '../../docs/assets/chaoslab-logo.svg';
import './styles.css';

const stages = [
  { number: '01', name: 'Traffic generator', label: 'Arrival stream', description: 'Generates requests with fixed gaps or quantized-exponential arrivals.' },
  { number: '02', name: 'API server', label: 'First service', description: 'Admits requests into available slots or a bounded FIFO queue.' },
  { number: '03', name: 'Database', label: 'Second service', description: 'Processes admitted requests after the API stage, with its own slots and queue.' },
] as const;

function App() {
  return (
    <>
      <a className="skip-link" href="#main">Skip to content</a>
      <header className="topbar">
        <div className="topbar-inner">
          <a className="brand" href="#top" aria-label="ChaosLab home">
            <img src={logo} alt="ChaosLab" />
          </a>
          <span className="topbar-description">Distributed systems, simulated.</span>
          <span className="status"><span aria-hidden="true" />Under development</span>
        </div>
      </header>

      <main id="main">
        <div className="page" id="top">
          <div className="page-heading">
            <div>
              <p className="eyebrow"><span aria-hidden="true">●</span> MODEL OVERVIEW <span className="slash">/</span> BASELINE 01</p>
              <h1>Understand the system<br /><span>before adding complexity.</span></h1>
              <p className="intro">A closer look at the first ChaosLab model: requests move through two capacity-constrained services, one event at a time.</p>
            </div>
            <div className="heading-aside"><span>PROJECT STATUS</span><strong>Early development</strong><p>Baseline engine available.<br />Run simulations in your browser.</p></div>
          </div>

          <div className="content-grid">
            <div className="primary-column">
              <section className="panel architecture" aria-labelledby="architecture-title">
                <div className="panel-heading">
                  <div><p className="section-label">01 / ARCHITECTURE</p><h2 id="architecture-title">The baseline request path</h2></div>
                  <span className="tag">FIXED TOPOLOGY</span>
                </div>
                <p className="panel-intro">A tandem queue model with a single route, explicit rejection, and accounted unfinished work in partial runs.</p>
                <ol className="stages">
                  {stages.map((stage, index) => (
                    <li className="stage" key={stage.number}>
                      <div className="stage-top"><span className="stage-number">{stage.number}</span><span className="stage-label">{stage.label}</span></div>
                      <h3>{stage.name}</h3><p>{stage.description}</p>
                      {index > 0 && <span className="rejection"><span aria-hidden="true">↳</span> Rejects when full</span>}
                    </li>
                  ))}
                </ol>
                <div className="architecture-note"><span className="note-icon" aria-hidden="true">↳</span><p><strong>Terminal outcomes</strong> Requests complete after database service or are rejected on admission at either service when its slots and queue are full.</p></div>
              </section>

              <SimulationPanel />

              <section className="panel concepts" aria-labelledby="concepts-title">
                <div className="panel-heading"><div><p className="section-label">03 / MODEL NOTES</p><h2 id="concepts-title">How the simulation thinks</h2></div></div>
                <div className="concept-grid">
                  <article><span className="concept-icon" aria-hidden="true">◷</span><h3>Discrete events</h3><p>Logical time advances to the next arrival or service completion, independent of wall time.</p></article>
                  <article><span className="concept-icon" aria-hidden="true">≋</span><h3>Seeded replay</h3><p>The same configuration and seed reproduce outcomes in the same engine build and JavaScript environment.</p></article>
                  <article><span className="concept-icon" aria-hidden="true">⌁</span><h3>Bounded work</h3><p>Capacity, queues, execution budgets, and drain limits keep the model's boundaries explicit.</p></article>
                  <article><span className="concept-icon" aria-hidden="true">∅</span><h3>Defined limitations</h3><p>No outages, network delay, or retries are modeled. The API slot is released at database handoff.</p></article>
                </div>
              </section>
            </div>

            <aside className="sidebar" aria-label="Simulation information">
              <section className="panel simulation" aria-labelledby="simulation-title">
                <p className="section-label">SIMULATION</p><h2 id="simulation-title">Run locally</h2>
                <div className="engine-status"><span className="status-dot" aria-hidden="true" /><div><strong>Browser-side simulation</strong><p>Runs in a dedicated Web Worker</p></div></div>
                <p className="sidebar-copy">Choose a fixed or stochastic workload, then inspect the results produced by the baseline engine.</p>
                <a className="runner-link" href="#simulation">Configure a simulation <span aria-hidden="true">→</span></a>
                <p className="quiet-note">No account, API key, or server is required.</p>
              </section>
              <section className="panel scope" aria-labelledby="scope-title">
                <p className="section-label">MODEL AT A GLANCE</p><h2 id="scope-title">Current scope</h2>
                <dl><div><dt>Route</dt><dd>API → Database</dd></div><div><dt>Time</dt><dd>Integer milliseconds</dd></div><div><dt>Queues</dt><dd>Bounded FIFO</dd></div><div><dt>Results</dt><dd>Event-derived</dd></div></dl>
                <p>Results are simulated under documented assumptions, not measurements of real infrastructure.</p>
              </section>
            </aside>
          </div>
          <footer><span>CHAOSLAB <span className="footer-divider">/</span> MODEL OVERVIEW</span><span>Built for understanding distributed systems.</span></footer>
        </div>
      </main>
    </>
  );
}

const root = document.getElementById('root');
if (!root) throw new Error('Missing application root');
createRoot(root).render(<StrictMode><App /></StrictMode>);
