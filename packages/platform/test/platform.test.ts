import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clientIp } from '../src/index.ts';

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
