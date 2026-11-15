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
          <span className="topbar-description">SIMULATION WORKBENCH <span>/</span> BASELINE MODEL</span>
          <div className="topbar-end"><span className="status"><span aria-hidden="true" />Runs locally</span><span className="topbar-version">EARLY DEVELOPMENT</span></div>
        </div>
      </header>

      <main id="main">
        <div className="page" id="top">
          <div className="page-heading">
            <div>
              <p className="eyebrow"><span aria-hidden="true">●</span> DISTRIBUTED SYSTEMS <span className="slash">/</span> SIMULATED</p>
              <h1>Understand how systems <span>behave under load.</span></h1>
              <p className="intro">Experiment with simulated traffic, service capacity, and queues in your browser. Explore how requests move from arrival to outcome.</p>
            </div>
            <a className="hero-action" href="#simulation">Configure a simulation <span aria-hidden="true">↗</span></a>
          </div>

          <div className="content-grid">
            <div className="primary-column">
              <SimulationPanel />
              <section className="panel architecture" aria-labelledby="architecture-title">
                <div className="panel-heading">
                  <div><p className="section-label">01 <span>/</span> SYSTEM MODEL</p><h2 id="architecture-title">The baseline request path</h2></div>
                  <span className="tag">FIXED TOPOLOGY <span aria-hidden="true">↗</span></span>
                </div>
                <p className="panel-intro">One route, two capacity-limited services. Requests complete or are rejected when a stage is full.</p>
                <ol className="stages">
                  {stages.map((stage, index) => (
                    <li className="stage" key={stage.number}>
                      <div className="stage-top"><span className="stage-icon" aria-hidden="true">{index === 0 ? '↗' : index === 1 ? '▦' : '▤'}</span><span className="stage-label">{stage.label}</span><span className="stage-number">{stage.number}</span></div>
                      <h3>{stage.name}</h3><p>{stage.description}</p>
                      <span className="stage-meta">{index > 0 ? 'BOUNDED FIFO QUEUE' : 'FIXED OR STOCHASTIC'}</span>
                    </li>
                  ))}
                </ol>
                <div className="architecture-note"><span className="note-icon" aria-hidden="true">ⓘ</span><p><strong>Simulation, not telemetry.</strong> Results describe this simplified model, not a measurement of real infrastructure.</p></div>
              </section>

              <section className="panel concepts" aria-labelledby="concepts-title">
                <div className="panel-heading"><div><p className="section-label">04 / MODEL NOTES</p><h2 id="concepts-title">How the simulation thinks</h2></div></div>
                <div className="concept-grid">
                  <article><span className="concept-icon" aria-hidden="true">◷</span><h3>Discrete events</h3><p>Logical time advances to the next arrival or service completion, independent of wall time.</p></article>
                  <article><span className="concept-icon" aria-hidden="true">≋</span><h3>Seeded replay</h3><p>The same configuration and seed reproduce outcomes in the same engine build and JavaScript environment.</p></article>
                  <article><span className="concept-icon" aria-hidden="true">⌁</span><h3>Bounded work</h3><p>Capacity, queues, execution budgets, and drain limits keep the model's boundaries explicit.</p></article>
                  <article><span className="concept-icon" aria-hidden="true">∅</span><h3>Defined limitations</h3><p>No outages, network delay, or retries are modeled. The API slot is released at database handoff.</p></article>
                </div>
              </section>
            </div>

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
