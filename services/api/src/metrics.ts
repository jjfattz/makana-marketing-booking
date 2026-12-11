/** Request timings for the HQ services page: the last 2,000 requests this instance served. */
const MAX = 2000;
const ms: number[] = [];
const bad: boolean[] = [];
export const metrics = {
  record(duration: number, status: number) {
    ms.push(duration);
    bad.push(status >= 500);
    if (ms.length > MAX) {
      ms.shift();
      bad.shift();
    }
  },
  summary() {
    if (!ms.length) return { count: 0, p95: 0, errorRate: 0 };
    const sorted = [...ms].sort((a, b) => a - b);
    return { count: ms.length, p95: Math.round(sorted[Math.floor(sorted.length * 0.95)] ?? 0), errorRate: Math.round((bad.filter(Boolean).length / bad.length) * 1000) / 10 };
  }
};
