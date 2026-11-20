import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SimulationPanel } from '../src/features/simulation/SimulationPanel.js';
import { SimulationResults } from '../src/features/simulation/SimulationResults.js';
import { ResultsDashboard } from '../src/features/simulation/ResultsDashboard.js';
import { SimulationEngine, runScenario } from '../src/simulation/engine.js';
import { fixture, outageFixture, stochasticFixture } from './fixture.js';

describe('simulation presentation', () => {
  it('renders failed outcomes, exact failed traffic, and observed recovery', () => {
    const result = runScenario(outageFixture());
    const html = renderToStaticMarkup(createElement(SimulationResults, { result, preferredView: 'counts' }));
    expect(html).toContain('5 = 2 + 2 + 1 + 0');
    expect(html).toContain('recovery observed at 6 ms');
    expect(html).toContain('Lost active 1, queued 0; unavailable rejections 2.');
    expect(html).toContain('Four rows show exact counts');
    expect(html).toContain('<th scope="col">Failed</th>');
    expect(html).toContain('outcome-failed');
    expect(html).toContain('Window downtime');
    const engine = new SimulationEngine(outageFixture());
    while (!engine.done && engine.step(1).lastEvent?.kind !== 'service_failure') { /* advance to boundary */ }
    engine.cancel();
    const partial = renderToStaticMarkup(createElement(SimulationResults, { result: engine.result() }));
    expect(partial).toContain('Failure observed at 3 ms; recovery not observed');
    expect(partial).toContain('partial run');
  });
  it('renders labeled controls without constructing a Worker during render', () => {
    const html = renderToStaticMarkup(createElement(SimulationPanel));
    for (const label of ['Starting preset', 'Random seed', 'Simulation horizon', 'Arrival distribution', 'API capacity', 'Database capacity', 'Start simulation', 'Cancel', 'Reset']) expect(html).toContain(label);
    expect(html).toContain('Preparing runner');
    expect(html).toContain('role="status"');
  });

  it('associates select controls with their field guidance', () => {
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
    expect(html).toContain('Simulation Analytics');
    expect(html).toContain('Offered = completed + rejected + unfinished: 0 = 0 + 0 + 0');
    expect(html).toContain('Not available');
    expect(html).toMatch(/Window throughput<\/dt><dd>Not available<\/dd>/);
    expect(html).toContain('Submitted configuration');
    expect(html).toContain('Seed 1');
    expect(html).toContain('No traffic observations: the arrival window is empty.');
    expect(html).toContain('class="dashboard-disclosure additional-analysis" open=""');
  });

  it('labels real truncated results and retains submitted configuration', () => {
    const config = stochasticFixture({ seed: 42, limits: { ...stochasticFixture().limits, maxProcessedEvents: 1 } });
    const result = runScenario(config);
    expect(result.status).toBe('truncated');
    const html = renderToStaticMarkup(createElement(SimulationResults, { result }));
    expect(html).toContain('partial run');
    expect(html).toContain('data-status="truncated"');
    expect(html).toContain('Processed event limit reached');
    expect(html).toContain('Seed 42');
    expect(html).toContain('Not available');
    expect(html).toContain('unfinished');
    expect(html).toContain('Partial observations only.');
  });

  it('renders exact traffic intervals, counts, chart names and a keyboard selector', () => {
    const result = runScenario(fixture());
    const html = renderToStaticMarkup(createElement(SimulationResults, { result, preferredView: 'counts' }));
    expect(html).toContain('Traffic over time');
    expect(html).toContain('role="img"');
    expect(html).toContain('type="range"');
    expect(html).toContain('aria-valuetext="[0, 1) ms: Offered 1, Completed 0, Rejected 0. Within arrival window"');
    expect(html).toContain('<th scope="row">[5, 6)</th><td>0</td><td>1</td><td>0</td>');
    expect(html).toContain('Exact traffic counts by half-open logical-time interval');
    expect(html).toContain('Show series');
    expect(html).toContain('SOURCE BUCKET ACTIVITY');
    expect(html).toContain('Chart type');
    expect(html).toContain('Activity heatmap');
    expect(html).toContain('SIMULATED TIME (MS)');
    expect(html).not.toContain('class="activity-trace');
    expect(html).toContain('activity-cell');
    expect(html).toContain('Three rows show exact counts');
  });

  it('renders dense rate observations without changing engine results', () => {
    const result = runScenario(fixture({ arrival: { horizonMs: 100, gapMs: 1 } }));
    const before = structuredClone(result);
    const html = renderToStaticMarkup(createElement(SimulationResults, { result }));
    expect(html).toContain('data-view="rate"');
    expect(html).toContain('activity-trace');
    expect(html).toContain('traffic-grid-vertical');
    expect(html).toContain('Coverage [0,');
    expect(result).toEqual(before);
  });

  it('shows a real cancelled partial result and unavailable window metrics', () => {
    const engine = new SimulationEngine(fixture({ arrival: { horizonMs: 20, gapMs: 1 } }));
    engine.step(1); engine.cancel();
    const result = engine.result();
    const html = renderToStaticMarkup(createElement(SimulationResults, { result }));
    expect(result.status).toBe('cancelled');
    expect(html).toContain('data-status="cancelled"');
    expect(html).toContain('class="dashboard-disclosure additional-analysis"><summary>');
    expect(html).toContain('Cancelled by visitor');
    expect(html).toContain('partial run');
    expect(html).toMatch(/Window throughput<\/dt><dd>Not available<\/dd>/);
    expect(html).toContain('1 = 0 + 0 + 1');
    expect(html).toContain('Incomplete final source bucket');
    expect(html).not.toContain('Inspect rate window');
  });

  it('shows observed unfinished work and unavailable window and latency values for an early cancellation', () => {
    const engine = new SimulationEngine(fixture({ arrival: { horizonMs: 20, gapMs: 1 } }));
    engine.step(1); engine.cancel();
    const html = renderToStaticMarkup(createElement(ResultsDashboard, { result: engine.result() }));
    expect(html).toContain('Partial run.');
    expect(html).toMatch(/Unfinished<\/span><strong class="result-value">1<\/strong>/);
    expect(html).toMatch(/API server<\/span><strong>Not available<\/strong>/);
    expect(html).toMatch(/Minimum<\/span><strong>Not available<\/strong>/);
    expect(html).toContain('no distribution or percentiles are collected');
  });

  it('uses event-derived utilization and completed latency summaries in the dashboard', () => {
    const html = renderToStaticMarkup(createElement(ResultsDashboard, { result: runScenario(fixture()) }));
    expect(html).toMatch(/API server<\/span><strong>100%<\/strong>/);
    expect(html).toMatch(/Database<\/span><strong>0%<\/strong>/);
    expect(html).toMatch(/Minimum<\/span><strong>5 ms<\/strong>/);
    expect(html).toMatch(/Mean<\/span><strong>5 ms<\/strong>/);
    expect(html).toMatch(/Maximum<\/span><strong>5 ms<\/strong>/);
    expect(html).toContain('Stage counts are not unique-request totals');
  });
});
