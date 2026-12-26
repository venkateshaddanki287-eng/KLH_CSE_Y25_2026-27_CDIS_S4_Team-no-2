import os from 'node:os';
import type { Request, Response, NextFunction } from 'express';

const MAX_LATENCY_SAMPLES = 500;

interface TenantMetricCounter {
  requests: number;
  mutations: number;
  errors: number;
  lastActiveAt: string;
}

class TelemetryStore {
  readonly startedAt = Date.now();
  readonly instanceId = process.env.EC2_INSTANCE_ID || process.env.HOSTNAME || os.hostname();
  readonly availabilityZone = process.env.AWS_AVAILABILITY_ZONE || 'local';
  totalRequests = 0;
  totalErrors = 0;
  statusBuckets = { '2xx': 0, '3xx': 0, '4xx': 0, '5xx': 0 };
  private latenciesMs: number[] = [];
  private byTenant = new Map<string, TenantMetricCounter>();

  record(input: {
    statusCode: number;
    durationMs: number;
    method: string;
    organizationId?: string;
    isMutation: boolean;
    emitEmf: boolean;
    namespace: string;
    environment: string;
  }): void {
    this.totalRequests += 1;
    if (input.statusCode >= 500) this.totalErrors += 1;

    if (input.statusCode >= 200 && input.statusCode < 300) this.statusBuckets['2xx'] += 1;
    else if (input.statusCode >= 300 && input.statusCode < 400) this.statusBuckets['3xx'] += 1;
    else if (input.statusCode >= 400 && input.statusCode < 500) this.statusBuckets['4xx'] += 1;
    else if (input.statusCode >= 500) this.statusBuckets['5xx'] += 1;

    this.latenciesMs.push(input.durationMs);
    if (this.latenciesMs.length > MAX_LATENCY_SAMPLES) {
      this.latenciesMs.shift();
    }

    if (input.organizationId) {
      const existing = this.byTenant.get(input.organizationId) ?? {
        requests: 0,
        mutations: 0,
        errors: 0,
        lastActiveAt: new Date().toISOString(),
      };
      existing.requests += 1;
      if (input.isMutation && input.statusCode < 400) existing.mutations += 1;
      if (input.statusCode >= 400) existing.errors += 1;
      existing.lastActiveAt = new Date().toISOString();
      this.byTenant.set(input.organizationId, existing);
    }

    // CloudWatch Embedded Metric Format (EMF): automatically indexed as custom metrics by CloudWatch Logs.
    if (input.emitEmf) {
      const emf = {
        _aws: {
          Timestamp: Date.now(),
          CloudWatchMetrics: [
            {
              Namespace: input.namespace,
              Dimensions: input.organizationId
                ? [['Environment'], ['Environment', 'OrganizationId']]
                : [['Environment']],
              Metrics: [
                { Name: 'RequestCount', Unit: 'Count' },
                { Name: 'RequestLatencyMs', Unit: 'Milliseconds' },
                { Name: 'ErrorCount', Unit: 'Count' },
                ...(input.isMutation ? [{ Name: 'TenantMutationCount', Unit: 'Count' }] : []),
              ],
            },
          ],
        },
        Environment: input.environment,
        InstanceId: this.instanceId,
        AvailabilityZone: this.availabilityZone,
        ...(input.organizationId ? { OrganizationId: input.organizationId } : {}),
        Method: input.method,
        StatusCode: input.statusCode,
        RequestCount: 1,
        RequestLatencyMs: input.durationMs,
        ErrorCount: input.statusCode >= 500 ? 1 : 0,
        ...(input.isMutation && input.statusCode < 400 ? { TenantMutationCount: 1 } : {}),
      };
      console.log(JSON.stringify(emf));
    }
  }

  getLatencySummary() {
    if (this.latenciesMs.length === 0) {
      return { avgMs: 0, p95Ms: 0, maxMs: 0, sampleCount: 0 };
    }
    const sorted = [...this.latenciesMs].sort((a, b) => a - b);
    const sum = sorted.reduce((acc, v) => acc + v, 0);
    const p95Index = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95));
    return {
      avgMs: Number((sum / sorted.length).toFixed(2)),
      p95Ms: Number((sorted[p95Index] ?? 0).toFixed(2)),
      maxMs: Number((sorted[sorted.length - 1] ?? 0).toFixed(2)),
      sampleCount: sorted.length,
    };
  }

  getAggregateSnapshot() {
    const memory = process.memoryUsage();
    return {
      instanceId: this.instanceId,
      availabilityZone: this.availabilityZone,
      uptimeSeconds: Math.floor((Date.now() - this.startedAt) / 1000),
      totalRequests: this.totalRequests,
      totalErrors: this.totalErrors,
      activeTenantsObserved: this.byTenant.size,
      statusCodes: { ...this.statusBuckets },
      latency: this.getLatencySummary(),
      memoryMb: {
        rss: Number((memory.rss / (1024 * 1024)).toFixed(2)),
        heapUsed: Number((memory.heapUsed / (1024 * 1024)).toFixed(2)),
      },
    };
  }

  getTenantSnapshot(organizationId: string): TenantMetricCounter {
    return (
      this.byTenant.get(organizationId) ?? {
        requests: 0,
        mutations: 0,
        errors: 0,
        lastActiveAt: '',
      }
    );
  }
}

export const telemetry = new TelemetryStore();

export function createTelemetryMiddleware(options: {
  emitEmf: boolean;
  namespace: string;
  environment: string;
}) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const startedAt = Date.now();
    res.on('finish', () => {
      const durationMs = Date.now() - startedAt;
      const orgId = res.locals.tenant?.organization.id;
      const isMutation = req.method === 'POST' || req.method === 'PATCH' || req.method === 'PUT' || req.method === 'DELETE';
      telemetry.record({
        statusCode: res.statusCode,
        durationMs,
        method: req.method,
        organizationId: orgId,
        isMutation,
        emitEmf: options.emitEmf,
        namespace: options.namespace,
        environment: options.environment,
      });
    });
    next();
  };
}
