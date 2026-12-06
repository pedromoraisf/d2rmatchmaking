// The route on the server span (trace-roots TRR-02, TRR-04). `instrumentation-http` starts the server span before the router
// has chosen a route, so it can only name it by its method. This hook runs once the route is known (`onRequest`, before any
// guard answers) and gives the active span its final name, `<METHOD> <route template>`, and `http.route`. A request that
// matched no route keeps the method alone and gets no attribute: a path nobody registered never becomes a name.
import { trace } from '@opentelemetry/api';
import type { FastifyInstance } from 'fastify';

/** The attribute that carries the route template: the metrics use the same key (`request-metrics.ts`). */
export const HTTP_ROUTE = 'http.route';

/** Names the server span of every request that matched a route by its method and template, and sets `http.route`. */
export function registerRouteSpans(app: FastifyInstance): void {
  app.addHook('onRequest', async (request) => {
    const template = request.routeOptions.url;
    if (template === undefined) {
      return;
    }
    const span = trace.getActiveSpan();
    span?.updateName(`${request.method} ${template}`);
    span?.setAttribute(HTTP_ROUTE, template);
  });
}
