# ADR 0001: Browser-only modular monolith

**Status:** Accepted; implemented in the headless engine and browser runner. Broader milestone acceptance remains open.

**Date:** 2026-11-01

## Context

ChaosLab must be deployable as static files while remaining independently testable and maintainable, with clear dependency boundaries and reproducible simulations. Its React and TypeScript interface uses a model that requires deterministic event processing and may later grow new component behaviors.

## Decision

Use one strict-TypeScript application with explicit domain, simulation, application, infrastructure, and presentation boundaries. Keep domain and simulation free of browser and UI imports. Use concrete modules and direct calls first; add an interface only at a boundary with a real alternate implementation or a test need. Run the engine in a Web Worker after the headless core is proven. Browser storage and import/export are infrastructure adapters, never sources of simulation truth. Add planned libraries at their milestones rather than installing the full stack now.

The first route is fixed to `Traffic Generator → API Server → Database`. The current overview presents that static path alongside configuration controls; it is not an executable graph editor.

## Consequences

- One language and deployable artifact lower build and operational cost; tests can run the engine without a browser.
- Clean dependency direction helps keep rendering and Worker timing out of model behavior.
- Static hosting removes server operations but limits CPU/memory to the visitor's device and makes any future browser storage local and disposable. Execution budgets limit work; portable versioned exports are planned.
- Explicit boundaries add some discipline, but do not require separate packages, dependency injection containers, repositories, or a generic component framework.
- Presentation libraries, if introduced, can be replaced without changing authoritative results. React Flow and Recharts are not currently installed.

## Alternatives considered

| Alternative | Reason rejected for initial scope |
| --- | --- |
| Backend service or database | Violates static deployment and adds operational cost and state management unrelated to model correctness |
| Separate engine package or microservices | Adds build and version coordination before there is a second consumer |
| UI-owned simulation state | Couples event processing to render cadence and makes headless testing difficult |
| Generic editable graph and plugin framework first | Greatly expands validation and event semantics before the fixed route is correct |
| Python engine in production | Requires an additional runtime or browser compilation path; Python remains useful for independent offline validation |

## Review trigger

Revisit package boundaries if a second consumer needs the engine, or the fixed-route code genuinely needs a second service behavior. Do not change deployment architecture solely to add more browser-side scenarios.
