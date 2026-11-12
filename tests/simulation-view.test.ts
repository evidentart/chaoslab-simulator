import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SimulationPanel } from '../src/features/simulation/SimulationPanel.js';
import { SimulationResults } from '../src/features/simulation/SimulationResults.js';
import { SimulationEngine, runScenario } from '../src/simulation/engine.js';
import { fixture, stochasticFixture } from './fixture.js';

describe('simulation presentation', () => {
  it('renders labeled controls without constructing a Worker during render', () => {
    const html = renderToStaticMarkup(createElement(SimulationPanel));
    for (const label of ['Starting preset', 'Random seed', 'Simulation horizon', 'Arrival distribution', 'API capacity', 'Database capacity', 'Start simulation', 'Cancel', 'Reset']) expect(html).toContain(label);
    expect(html).toContain('Preparing runner');
    expect(html).toContain('role="status"');
  });

  it('associates select controls with their visible help text', () => {
    const html = renderToStaticMarkup(createElement(SimulationPanel));
    for (const [control, hint] of [
      ['simulation-preset', 'simulation-preset-hint'],
      ['simulation-arrival-kind', 'simulation-arrival-kind-hint'],
      ['api-duration-kind', 'api-duration-hint'],
      ['database-duration-kind', 'database-duration-hint'],
    ]) {
      expect(html).toContain(`id="${control}" aria-describedby="${hint}"`);
      expect(html).toContain(`id="${hint}"`);
    }
  });

  it('shows real zero-horizon nulls as unavailable rather than fabricated zeros', () => {
    const result = runScenario(fixture({ arrival: { horizonMs: 0, gapMs: 1 } }));
    const html = renderToStaticMarkup(createElement(SimulationResults, { result }));
    expect(html).toContain('SIMULATED RESULTS');
    expect(html).toContain('Offered = completed + rejected + unfinished: 0 = 0 + 0 + 0');
    expect(html).toContain('Not available');
    expect(html).toMatch(/Window throughput<\/dt><dd>Not available<\/dd>/);
    expect(html).toContain('Submitted configuration');
    expect(html).toContain('Seed 1');
  });

  it('labels real truncated results and retains submitted configuration', () => {
    const config = stochasticFixture({ seed: 42, limits: { ...stochasticFixture().limits, maxProcessedEvents: 1 } });
    const result = runScenario(config);
    expect(result.status).toBe('truncated');
    const html = renderToStaticMarkup(createElement(SimulationResults, { result }));
    expect(html).toContain('partial run');
    expect(html).toContain('Processed event limit reached');
    expect(html).toContain('Seed 42');
    expect(html).toContain('Not available');
    expect(html).toContain('unfinished');
  });

  it('shows a real cancelled partial result and unavailable window metrics', () => {
    const engine = new SimulationEngine(fixture({ arrival: { horizonMs: 20, gapMs: 1 } }));
    engine.step(1); engine.cancel();
    const result = engine.result();
    const html = renderToStaticMarkup(createElement(SimulationResults, { result }));
    expect(result.status).toBe('cancelled');
    expect(html).toContain('Cancelled by visitor');
    expect(html).toContain('partial run');
    expect(html).toMatch(/Window throughput<\/dt><dd>Not available<\/dd>/);
    expect(html).toContain('1 = 0 + 0 + 1');
  });
});
