/**
 * How Makana's Cloud Run services are doing, for Makana HQ's Domains & services page and the platform overview.
 *
 * Production reads Cloud Monitoring, which Cloud Run reports to on its own: request latencies, request counts by
 * response class, and instance counts, per service, over the last hour. Nothing has to be added to the services.
 * Locally there is no Cloud Monitoring, so `SampleMonitoring` returns fixed sample numbers and says so (`sample`);
 * HQ labels them "Sample".
 */

/** One Cloud Run service over the last hour. */
export interface ServiceStats {
  /** The Cloud Run service name, such as makana-api. */
  service: string;
  /** 95th percentile request latency in milliseconds; null with no requests. */
  p95Ms: number | null;
  requests: number;
  /** Responses with a 5xx status. */
  errors: number;
  /** Instances running now (active and idle); null when Cloud Monitoring has no recent point. */
  instances: number | null;
}

export interface Monitoring {
  kind: 'google' | 'sample';
  /** True when the numbers are made up (local development and tests). */
  sample: boolean;
  /** The given Cloud Run services over the last hour, in the same order. */
  services(names: string[]): Promise<ServiceStats[]>;
}

/** google-auth-library's client, or a stand-in in tests. */
export type MonitoringClient = { request: (o: { url: string; method: string; validateStatus?: () => boolean }) => Promise<{ status: number; data: any }> };
type Series = { resource?: { labels?: Record<string, string> }; metric?: { labels?: Record<string, string> }; points?: { value?: { doubleValue?: number; int64Value?: string } }[] };

/** Cloud Monitoring's REST API (timeSeries.list), as the API's service account (roles/monitoring.viewer). */
export class CloudMonitoring implements Monitoring {
  kind = 'google' as const;
  sample = false;
  private project: string;
  private client: Promise<MonitoringClient>;
  /** Cloud Monitoring is read at most once a minute, however many staff have HQ open. */
  private cache: { at: number; key: string; stats: Promise<ServiceStats[]> } | null = null;
  constructor(project: string, client?: MonitoringClient) {
    this.project = project;
    this.client = client ? Promise.resolve(client) : import('google-auth-library').then(({ GoogleAuth }) => new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/monitoring.read'] }).getClient() as any);
  }
  private async series(metric: string, names: string[], minutes: number, aligner: string, reducer: string, extraGroup?: string): Promise<Series[]> {
    const end = new Date();
    const q = new URLSearchParams({
      filter: `metric.type="${metric}" AND resource.type="cloud_run_revision" AND resource.labels.service_name=one_of(${names.map((n) => `"${n}"`).join(',')})`,
      'interval.startTime': new Date(end.getTime() - minutes * 60_000).toISOString(),
      'interval.endTime': end.toISOString(),
      'aggregation.alignmentPeriod': `${minutes * 60}s`,
      'aggregation.perSeriesAligner': aligner,
      'aggregation.crossSeriesReducer': reducer
    });
    q.append('aggregation.groupByFields', 'resource.labels.service_name');
    if (extraGroup) q.append('aggregation.groupByFields', extraGroup);
    const c = await this.client;
    const out: Series[] = [];
    let page = '';
    do {
      const url = `https://monitoring.googleapis.com/v3/projects/${this.project}/timeSeries?${q}${page ? `&pageToken=${encodeURIComponent(page)}` : ''}`;
      const res = await c.request({ url, method: 'GET', validateStatus: () => true });
      if (res.status >= 400) throw new Error(`Cloud Monitoring: ${res.data?.error?.message ?? `HTTP ${res.status}`}`);
      out.push(...(res.data?.timeSeries ?? []));
      page = res.data?.nextPageToken ?? '';
    } while (page);
    return out;
  }
  services(names: string[]): Promise<ServiceStats[]> {
    const key = names.join(',');
    if (this.cache && this.cache.key === key && Date.now() - this.cache.at < 60_000) return this.cache.stats;
    const stats = this.read(names);
    this.cache = { at: Date.now(), key, stats };
    stats.catch(() => (this.cache = null));
    return stats;
  }
  private async read(names: string[]): Promise<ServiceStats[]> {
    const [latency, counts, instances] = await Promise.all([
      this.series('run.googleapis.com/request_latencies', names, 60, 'ALIGN_DELTA', 'REDUCE_PERCENTILE_95'),
      this.series('run.googleapis.com/request_count', names, 60, 'ALIGN_DELTA', 'REDUCE_SUM', 'metric.labels.response_code_class'),
      this.series('run.googleapis.com/container/instance_count', names, 5, 'ALIGN_MAX', 'REDUCE_SUM')
    ]);
    const of = (s: Series) => s.resource?.labels?.service_name ?? '';
    // Points come newest first; a window can straddle two alignment periods.
    const latest = (s?: Series) => {
      const v = s?.points?.[0]?.value;
      return v ? Number(v.doubleValue ?? v.int64Value ?? 0) : null;
    };
    const total = (s: Series) => (s.points ?? []).reduce((sum, p) => sum + Number(p.value?.int64Value ?? p.value?.doubleValue ?? 0), 0);
    return names.map((service) => {
      const mine = counts.filter((s) => of(s) === service);
      const requests = mine.reduce((sum, s) => sum + total(s), 0);
      const errors = mine.filter((s) => s.metric?.labels?.response_code_class === '5xx').reduce((sum, s) => sum + total(s), 0);
      const p95 = latest(latency.find((s) => of(s) === service));
      return { service, p95Ms: requests && p95 != null ? Math.round(p95) : null, requests, errors, instances: latest(instances.find((s) => of(s) === service)) };
    });
  }
}

/** Fixed numbers for development and tests, where there's no Cloud Monitoring. Never shown without a "Sample" label. */
export class SampleMonitoring implements Monitoring {
  kind = 'sample' as const;
  sample = true;
  private static readonly SAMPLE: Record<string, Omit<ServiceStats, 'service'>> = {
    'makana-api': { p95Ms: 118, requests: 48_210, errors: 19, instances: 3 },
    'makana-auth': { p95Ms: 64, requests: 1_904, errors: 0, instances: 1 },
    'makana-edge': { p95Ms: 31, requests: 26_455, errors: 3, instances: 2 }
  };
  async services(names: string[]): Promise<ServiceStats[]> {
    return names.map((service) => ({ service, ...(SampleMonitoring.SAMPLE[service] ?? { p95Ms: null, requests: 0, errors: 0, instances: null }) }));
  }
}
