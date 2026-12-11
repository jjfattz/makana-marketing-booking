/** Cloud Run entry point for the site edge. */
import { serve } from '@hono/node-server';
import { platformFromEnv } from '@makana/platform';
import { createEdge } from './app.ts';

const p = await platformFromEnv();
const app = createEdge(p);
const port = Number(process.env.PORT ?? 8080);
serve({ fetch: app.fetch, port }, () => console.log(`edge listening on :${port}`));
