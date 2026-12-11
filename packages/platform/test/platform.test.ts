import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clientIp, CloudMonitoring, SampleMonitoring, type MonitoringClient } from '../src/index.ts';

test('clientIp ignores X-Forwarded-For entries the caller could have forged', () => {
  assert.equal(clientIp(undefined, 1), 'local');
  // Google's load balancer appends "<client>, <load balancer>" to whatever the caller sent.
  assert.equal(clientIp('6.6.6.6, 203.0.113.9, 34.120.0.1', 1), '203.0.113.9');
  assert.equal(clientIp('203.0.113.9, 34.120.0.1', 1), '203.0.113.9');
  // Locally there are no proxies: the last entry is the caller.
  assert.equal(clientIp('10.0.0.1', 0), '10.0.0.1');
  // Fewer entries than hops falls back to the first one rather than failing.
  assert.equal(clientIp('203.0.113.9', 3), '203.0.113.9');
});

test('CloudMonitoring reads p95 latency, 5xx share and instances per Cloud Run service', async () => {
  const urls: string[] = [];
  const series = (service: string, points: object[], metric?: Record<string, string>) => ({ resource: { labels: { service_name: service } }, ...(metric ? { metric: { labels: metric } } : {}), points });
  const client: MonitoringClient = {
    async request({ url }) {
      urls.push(url);
      const q = new URL(url).searchParams;
      const metric = /metric\.type="([^"]+)"/.exec(q.get('filter') ?? '')?.[1];
      if (metric === 'run.googleapis.com/request_latencies') return { status: 200, data: { timeSeries: [series('makana-api', [{ value: { doubleValue: 117.6 } }])] } };
      if (metric === 'run.googleapis.com/request_count') {
        // Two alignment periods for one class: both count.
        return { status: 200, data: { timeSeries: [series('makana-api', [{ value: { int64Value: '900' } }, { value: { int64Value: '80' } }], { response_code_class: '2xx' }), series('makana-api', [{ value: { int64Value: '20' } }], { response_code_class: '5xx' })] } };
      }
      return { status: 200, data: { timeSeries: [series('makana-api', [{ value: { int64Value: '3' } }]), series('makana-edge', [{ value: { int64Value: '1' } }])] } };
    }
  };
  const m = new CloudMonitoring('proj', client);
  const [apiStats, edge] = await m.services(['makana-api', 'makana-edge']);
  assert.deepEqual(apiStats, { service: 'makana-api', p95Ms: 118, requests: 1000, errors: 20, instances: 3 });
  assert.deepEqual(edge, { service: 'makana-edge', p95Ms: null, requests: 0, errors: 0, instances: 1 }, 'no requests: no latency');
  assert.ok(urls.every((u) => u.startsWith('https://monitoring.googleapis.com/v3/projects/proj/timeSeries?')));
  assert.match(decodeURIComponent(urls[0]!), /service_name=one_of\("makana-api","makana-edge"\)/);
  // Read once a minute at most.
  await m.services(['makana-api', 'makana-edge']);
  assert.equal(urls.length, 3);

  const failing = new CloudMonitoring('proj', { request: async () => ({ status: 403, data: { error: { message: 'Permission denied' } } }) });
  await assert.rejects(failing.services(['makana-api']), /Cloud Monitoring: Permission denied/);
  assert.equal(new SampleMonitoring().sample, true);
});
