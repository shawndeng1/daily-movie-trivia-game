// Preloaded only in the private benchmark child. IPC avoids a diagnostic HTTP route.
import { monitorEventLoopDelay, performance } from "node:perf_hooks";
import pg from "pg";
const { Pool, Client } = pg;
const loop = monitorEventLoopDelay({ resolution: 10 });
let wave;
const pools = new Set();
const transactions = new WeakMap();
const originalConnect = Pool.prototype.connect;
Pool.prototype.connect = function (callback) {
  pools.add(this);
  const start = performance.now();
  const record = () => wave?.waits.push(performance.now() - start);
  if (callback)
    return originalConnect.call(this, (...args) => {
      record();
      callback(...args);
    });
  return originalConnect.call(this).then((client) => {
    record();
    return client;
  });
};
const originalQuery = Client.prototype.query;
Client.prototype.query = function (config, ...args) {
  const statement = (typeof config === "string" ? config : config?.text) || "";
  const now = performance.now();
  if (/^begin/i.test(statement)) transactions.set(this, now);
  if (/^(commit|rollback)/i.test(statement) && transactions.has(this)) {
    wave?.transactions.push(now - transactions.get(this));
    transactions.delete(this);
  }
  return originalQuery.call(this, config, ...args);
};
const sample = () => {
  if (!wave) return;
  wave.rss = Math.max(wave.rss, process.memoryUsage.rss());
  for (const pool of pools) {
    wave.busy = Math.max(wave.busy, pool.totalCount - pool.idleCount);
    wave.waiting = Math.max(wave.waiting, pool.waitingCount);
  }
};
const timer = setInterval(sample, 20);
timer.unref();
const p95 = (values) =>
  Math.round(
    values.sort((a, b) => a - b)[Math.ceil(values.length * 0.95) - 1] || 0,
  );
process.on("message", (message) => {
  if (message === "profile-start") {
    loop.reset();
    loop.enable();
    wave = {
      start: performance.now(),
      cpu: process.cpuUsage(),
      rss: process.memoryUsage.rss(),
      busy: 0,
      waiting: 0,
      waits: [],
      transactions: [],
    };
    process.send({ profile: "ready" });
  } else if (message === "profile-stop" && wave) {
    sample();
    loop.disable();
    const cpu = process.cpuUsage(wave.cpu);
    process.send({
      profile: "result",
      appCpuPct: Math.round(
        (cpu.user + cpu.system) / (10 * (performance.now() - wave.start)),
      ),
      rssMiB: Math.round(wave.rss / 1048576),
      loopP95ms: +(loop.percentile(95) / 1e6).toFixed(1),
      poolBusyMax: wave.busy,
      poolQueueMax: wave.waiting,
      checkoutP95ms: p95(wave.waits),
      transactionP95ms: p95(wave.transactions),
    });
    wave = undefined;
  }
});
