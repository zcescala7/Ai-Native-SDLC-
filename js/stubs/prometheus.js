/**
 * Prometheus / OpenTelemetry Metrics Stub
 * ---------------------------------------------------------------------------
 * Production Integration Point:
 * Replace sample generators with PromQL range queries:
 *   GET https://prom.internal.corp/api/v1/query_range?query=...
 */
(function (global) {
  'use strict';

  const SDLC = (global.SDLC = global.SDLC || {});
  SDLC.stubs = SDLC.stubs || {};

  class PrometheusStub {
    constructor() {
      this.mode = 'SIMULATED_STUB';
      this.endpoint = 'https://prom.internal.corp/api/v1';
      this.series = {
        errorRate:  this._seed(24, 0.08, 0.04),
        p99Latency: this._seed(24, 42, 6),
        throughput: this._seed(24, 4800, 320),
        saturation: this._seed(24, 38, 5)
      };
    }

    _seed(len, base, jitter) {
      const arr = [];
      for (let i = 0; i < len; i++) {
        arr.push(Math.max(0, Number((base + (Math.random() - 0.5) * jitter * 2).toFixed(2))));
      }
      return arr;
    }

    sampleTick({ canaryPct = 20, circuitState = 'CLOSED', faultInjected = false }) {
      const canaryFactor = canaryPct / 100;
      const faultSpike = faultInjected && circuitState !== 'OPEN' ? 1 : 0;

      const errBase = 0.06 + canaryFactor * 0.04 + faultSpike * 3.4;
      const latBase = 39 + canaryFactor * 7 + faultSpike * 145;
      const rpsBase = 4900 + (Math.random() - 0.5) * 400 - faultSpike * 1200;
      const satBase = 36 + canaryFactor * 12 + faultSpike * 42;

      const next = {
        errorRate:  Math.max(0.01, Number((errBase + (Math.random() - 0.45) * 0.06).toFixed(2))),
        p99Latency: Math.max(12, Math.round(latBase + (Math.random() - 0.5) * 9)),
        throughput: Math.max(800, Math.round(rpsBase)),
        saturation: Math.min(99, Math.max(10, Math.round(satBase + (Math.random() - 0.5) * 6)))
      };

      Object.keys(next).forEach((k) => {
        this.series[k].push(next[k]);
        if (this.series[k].length > 28) this.series[k].shift();
      });

      return { latest: next, series: this.series };
    }
  }

  SDLC.stubs.prometheus = new PrometheusStub();
})(window);
