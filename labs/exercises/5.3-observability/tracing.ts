/**
 * Provided code (not an exercise): an OpenTelemetry setup for tests, with spans kept in memory.
 * Don't change it.
 *
 * It does what the Node SDK does at startup in the project: registers the AsyncLocalStorage
 * context manager (so `context.active()` follows async calls), the W3C trace context propagator
 * (so `propagation.inject` writes `traceparent`), and a tracer provider. Spans go through a
 * SimpleSpanProcessor (exported as soon as they end) to an InMemorySpanExporter that the tests
 * read. IDs come from a counter, so every run produces the same IDs. The sampler is the SDK
 * default: parent-based, sampling every new trace.
 */
import { context, propagation, trace, type Tracer } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { W3CTraceContextPropagator } from '@opentelemetry/core';
import {
  InMemorySpanExporter,
  SimpleSpanProcessor,
  TracerProvider,
  type IdGenerator,
  type ReadableSpan,
} from '@opentelemetry/sdk-trace';

export interface TestTracing {
  /** A tracer from the registered provider. */
  readonly tracer: Tracer;
  /** Spans that ended, oldest first. */
  spans(): readonly ReadableSpan[];
  /** The ended spans whose name is `name`. */
  spansNamed(name: string): readonly ReadableSpan[];
  /** Forgets the ended spans. */
  reset(): void;
  /** Unregisters everything. Call it in afterAll. */
  shutdown(): Promise<void>;
}

function counterIds(): IdGenerator {
  let next = 1;
  const hex = (length: number) => (next++).toString(16).padStart(length, '0');
  return { generateTraceId: () => hex(32), generateSpanId: () => hex(16) };
}

export function setupTracing(): TestTracing {
  const contextManager = new AsyncLocalStorageContextManager();
  contextManager.enable();
  context.setGlobalContextManager(contextManager);
  propagation.setGlobalPropagator(new W3CTraceContextPropagator());

  const exporter = new InMemorySpanExporter();
  const provider = new TracerProvider({
    idGenerator: counterIds(),
    spanProcessors: [new SimpleSpanProcessor({ exporter })],
  });
  trace.setGlobalTracerProvider(provider);

  return {
    tracer: trace.getTracer('lab-5.3'),
    spans: () => exporter.getFinishedSpans(),
    spansNamed: (name) => exporter.getFinishedSpans().filter((span) => span.name === name),
    reset: () => {
      exporter.reset();
    },
    async shutdown() {
      await provider.shutdown();
      trace.disable();
      propagation.disable();
      context.disable();
    },
  };
}
