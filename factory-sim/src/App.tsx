import React, { useMemo, useState } from 'react'

function expRand(meanSeconds: number, rng: () => number) {
  return -Math.log(1 - rng()) * meanSeconds;
}

function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(max, n));
}

type SimInputs = {
  meanInterarrival: number;
  meanService: number;
  bufferCapacity: number;
  simMinutes: number;
  warmupMinutes: number;
  seed: number;
};

type SimResults = {
  simulatedTimeMin: number;
  effectiveTimeMin: number;
  completed: number;
  lost: number;
  throughputPerHour: number;
  utilization: number;
  avgWIP: number;
  avgQueue: number;
  avgWaitSeconds: number;
  notes: string[];
};

function makeRng(seed: number) {
  let t = seed >>> 0;
  return function () {
    t += 0x6D2B79F5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

function runSimulation(inputs: SimInputs): SimResults {
  const {
    meanInterarrival,
    meanService,
    bufferCapacity,
    simMinutes,
    warmupMinutes,
    seed,
  } = inputs;

  if (meanInterarrival <= 0 || meanService <= 0 || simMinutes <= 0) {
    return {
      simulatedTimeMin: 0,
      effectiveTimeMin: 0,
      completed: 0,
      lost: 0,
      throughputPerHour: 0,
      utilization: 0,
      avgWIP: 0,
      avgQueue: 0,
      avgWaitSeconds: 0,
      notes: ['Please use positive numbers for time inputs.'],
    };
  }

  const rng = makeRng(seed);

  let now = 0;
  const endTime = simMinutes * 60;
  const warmup = clamp(warmupMinutes, 0, simMinutes) * 60;

  let nextArrival = expRand(meanInterarrival, rng);
  let nextDeparture: number = Infinity;
  let serverBusy = false;
  let queue: number[] = [];
  const cap = bufferCapacity < 0 ? Infinity : Math.max(0, Math.floor(bufferCapacity));

  let last = 0;
  let areaWIP = 0;
  let areaQueue = 0;
  let busyTime = 0;

  let completed = 0;
  let lost = 0;
  let totalWait = 0;

  function accumulate(from: number, to: number) {
    const a = Math.max(from, warmup);
    const b = Math.min(to, endTime);
    if (b <= a) return;
    const dt = b - a;
    const wip = (serverBusy ? 1 : 0) + queue.length;
    areaWIP += wip * dt;
    areaQueue += queue.length * dt;
    busyTime += (serverBusy ? 1 : 0) * dt;
  }

  while (now < endTime) {
    const tNext = Math.min(nextArrival, nextDeparture, endTime);
    accumulate(last, tNext);
    now = tNext;
    last = now;

    if (nextArrival <= nextDeparture && nextArrival <= endTime) {
      const spaceAvailable = queue.length < cap;
      if (!serverBusy) {
        serverBusy = true;
        nextDeparture = now + expRand(meanService, rng);
      } else if (spaceAvailable) {
        queue.push(now);
      } else {
        lost++;
      }
      nextArrival = now + expRand(meanInterarrival, rng);
    } else if (nextDeparture < nextArrival && nextDeparture <= endTime) {
      completed++;
      if (queue.length > 0) {
        const enteredQueueAt = queue.shift()!;
        totalWait += now - enteredQueueAt;
        serverBusy = true;
        nextDeparture = now + expRand(meanService, rng);
      } else {
        serverBusy = false;
        nextDeparture = Infinity;
      }
    } else {
      break;
    }
  }

  const effectiveSeconds = Math.max(0, endTime - Math.max(0, warmup));
  const throughputPerHour = effectiveSeconds > 0 ? (completed * 3600) / effectiveSeconds : 0;
  const utilization = effectiveSeconds > 0 ? busyTime / effectiveSeconds : 0;
  const avgWIP = effectiveSeconds > 0 ? areaWIP / effectiveSeconds : 0;
  const avgQueue = effectiveSeconds > 0 ? areaQueue / effectiveSeconds : 0;
  const avgWaitSeconds = completed > 0 ? totalWait / completed : 0;

  const notes: string[] = [];
  const rho = meanService / meanInterarrival;
  if (rho >= 1) notes.push('Warning: Nominal load ≥ 1 (arrival ≥ service). Expect long queues/loss if buffer is finite.');
  if (bufferCapacity === 0) notes.push('Buffer capacity is 0 → no waiting allowed; arrivals are blocked whenever server is busy.');
  if (warmupMinutes > 0) notes.push(`Warmup of ${warmupMinutes} min excluded from stats.`);

  return {
    simulatedTimeMin: simMinutes,
    effectiveTimeMin: effectiveSeconds / 60,
    completed,
    lost,
    throughputPerHour,
    utilization,
    avgWIP,
    avgQueue,
    avgWaitSeconds,
    notes,
  };
}

export default function App() {
  const [inputs, setInputs] = useState<SimInputs>({
    meanInterarrival: 12,
    meanService: 10,
    bufferCapacity: 10,
    simMinutes: 120,
    warmupMinutes: 10,
    seed: 12345,
  });

  const [results, setResults] = useState<SimResults | null>(null);

  const handleRun = () => {
    setResults(runSimulation(inputs));
  };

  const handleRandomizeSeed = () => {
    setInputs((p) => ({ ...p, seed: Math.floor(Math.random() * 1e9) }));
  };

  const kpi = useMemo(() => {
    if (!results) return [] as { label: string; value: string }[];
    return [
      { label: 'Throughput (parts/hour)', value: results.throughputPerHour.toFixed(2) },
      { label: 'Utilization', value: (results.utilization * 100).toFixed(1) + '%' },
      { label: 'Avg WIP (parts)', value: results.avgWIP.toFixed(2) },
      { label: 'Avg Queue Length', value: results.avgQueue.toFixed(2) },
      { label: 'Avg Wait (sec)', value: results.avgWaitSeconds.toFixed(1) },
      { label: 'Completed', value: String(results.completed) },
      { label: 'Lost / Blocked', value: String(results.lost) },
      { label: 'Effective Sim Time (min)', value: results.effectiveTimeMin.toFixed(1) },
    ];
  }, [results]);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <div className="max-w-5xl mx-auto p-6">
        <header className="mb-6">
          <h1 className="text-3xl font-bold">Single-Station Factory Simulator</h1>
          <p className="text-slate-600 mt-1">
            Free, in-browser discrete-event simulation for a basic production line (M/M/1 with finite buffer).
            Tweak inputs, run, and see KPIs instantly. All calculations run locally in your browser.
          </p>
        </header>

        <section className="grid md:grid-cols-2 gap-6">
          <div className="bg-white rounded-2xl shadow p-5">
            <h2 className="text-xl font-semibold mb-3">Inputs</h2>
            <div className="grid grid-cols-1 gap-4">
              <label className="flex items-center justify-between gap-3">
                <span className="text-sm">Mean Interarrival (sec)</span>
                <input
                  type="number"
                  className="w-40 border rounded-xl px-3 py-2"
                  value={inputs.meanInterarrival}
                  min={0.1}
                  step={0.1}
                  onChange={(e) => setInputs({ ...inputs, meanInterarrival: parseFloat(e.target.value) })}
                />
              </label>
              <label className="flex items-center justify-between gap-3">
                <span className="text-sm">Mean Service (sec)</span>
                <input
                  type="number"
                  className="w-40 border rounded-xl px-3 py-2"
                  value={inputs.meanService}
                  min={0.1}
                  step={0.1}
                  onChange={(e) => setInputs({ ...inputs, meanService: parseFloat(e.target.value) })}
                />
              </label>
              <label className="flex items-center justify-between gap-3">
                <span className="text-sm">Buffer Capacity (waiting spots)</span>
                <input
                  type="number"
                  className="w-40 border rounded-xl px-3 py-2"
                  value={inputs.bufferCapacity}
                  step={1}
                  onChange={(e) => setInputs({ ...inputs, bufferCapacity: parseInt(e.target.value) })}
                />
              </label>
              <label className="flex items-center justify-between gap-3">
                <span className="text-sm">Sim Time (minutes)</span>
                <input
                  type="number"
                  className="w-40 border rounded-xl px-3 py-2"
                  value={inputs.simMinutes}
                  min={1}
                  step={1}
                  onChange={(e) => setInputs({ ...inputs, simMinutes: parseInt(e.target.value) })}
                />
              </label>
              <label className="flex items-center justify-between gap-3">
                <span className="text-sm">Warmup (minutes)</span>
                <input
                  type="number"
                  className="w-40 border rounded-xl px-3 py-2"
                  value={inputs.warmupMinutes}
                  min={0}
                  step={1}
                  onChange={(e) => setInputs({ ...inputs, warmupMinutes: parseInt(e.target.value) })}
                />
              </label>
              <label className="flex items-center justify-between gap-3">
                <span className="text-sm">Random Seed</span>
                <input
                  type="number"
                  className="w-40 border rounded-xl px-3 py-2"
                  value={inputs.seed}
                  step={1}
                  onChange={(e) => setInputs({ ...inputs, seed: parseInt(e.target.value) })}
                />
              </label>
              <div className="flex gap-3">
                <button
                  onClick={handleRun}
                  className="px-4 py-2 rounded-2xl bg-blue-600 text-white shadow hover:shadow-md"
                >
                  Run Simulation
                </button>
                <button
                  onClick={handleRandomizeSeed}
                  className="px-4 py-2 rounded-2xl bg-slate-200 hover:bg-slate-300"
                >
                  Randomize Seed
                </button>
              </div>
              <p className="text-xs text-slate-500">
                Tips: Set buffer to <code>-1</code> for infinite; if arrival &gt; service, expect long queues or losses.
              </p>
            </div>
          </div>

          <div className="bg-white rounded-2xl shadow p-5">
            <h2 className="text-xl font-semibold mb-3">Results</h2>
            {results ? (
              <div>
                <div className="grid md:grid-cols-2 gap-3">
                  {kpi.map((k) => (
                    <div key={k.label} className="rounded-xl border p-3">
                      <div className="text-xs text-slate-500">{k.label}</div>
                      <div className="text-lg font-semibold">{k.value}</div>
                    </div>
                  ))}
                </div>
                {results.notes.length > 0 && (
                  <div className="mt-4 bg-amber-50 border border-amber-200 text-amber-900 rounded-xl p-3 text-sm">
                    <div className="font-semibold mb-1">Notes</div>
                    <ul className="list-disc ml-5 space-y-1">
                      {results.notes.map((n, i) => (
                        <li key={i}>{n}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            ) : (
              <div className="text-slate-500 text-sm">
                Configure inputs on the left and click <span className="font-semibold">Run Simulation</span> to see KPIs.
              </div>
            )}
          </div>
        </section>

        <footer className="mt-8 text-xs text-slate-500">
          <p>
            Model assumptions: Poisson arrivals, exponential service, single server, FIFO queue, finite buffer (or infinite with -1),
            warmup period excluded from statistics. This is a teaching/demo tool—not a replacement for full DES suites.
          </p>
        </footer>
      </div>
    </div>
  );
}
