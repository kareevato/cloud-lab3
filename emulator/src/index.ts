import { deflateSync, crc32 } from "node:zlib";

type SensorType = "temperature" | "humidity" | "illuminance" | "camera";

interface Sensor {
  id: string;
  type: SensorType;
  unit: string;
  intervalMs: number;
  lat: number;
  lon: number;
  base: number;
  noise: number;
  current: number;
}

interface Stats {
  sent: number;
  errors: number;
}

const env = (name: string, fallback?: string): string => {
  const value = process.env[name] ?? fallback;
  if (value === undefined || value === "") throw new Error(`Missing env ${name}`);
  return value;
};

const interval = (name: string, fallback: number): number => {
  const ms = Number(process.env[name] ?? fallback);
  if (!Number.isInteger(ms) || ms < 20 || ms > 100) throw new Error(`${name} must be 20..100 ms`);
  return ms;
};

const API_URL = env("API_URL").replace(/\/$/, "");
const API_KEY = env("API_KEY");
const DURATION_S = Number(env("DURATION_SECONDS", "300"));
const CAMERA_PERIOD_S = Number(env("CAMERA_PERIOD_SECONDS", "15"));
const CAMERA_ENABLED = env("CAMERA_ENABLED", "true") === "true";
const ANOMALY_CHANCE = Number(env("ANOMALY_CHANCE", "0.002"));

if (CAMERA_PERIOD_S < 10 || CAMERA_PERIOD_S > 30) throw new Error("CAMERA_PERIOD_SECONDS must be 10..30");

const sensor = (s: Omit<Sensor, "current">): Sensor => ({ ...s, current: s.base });

const sensors: Sensor[] = [
  sensor({ id: env("TEMP_ID", "temp-lviv-01"), type: "temperature", unit: "°C", intervalMs: interval("TEMP_INTERVAL_MS", 50), lat: 49.8397, lon: 24.0297, base: 4, noise: 0.15 }),
  sensor({ id: env("HUM_ID", "hum-lviv-01"), type: "humidity", unit: "%", intervalMs: interval("HUM_INTERVAL_MS", 70), lat: 49.8412, lon: 24.0315, base: 78, noise: 0.3 }),
  sensor({ id: env("LIGHT_ID", "light-lviv-01"), type: "illuminance", unit: "lx", intervalMs: interval("LIGHT_INTERVAL_MS", 100), lat: 49.8379, lon: 24.0262, base: 850, noise: 12 }),
];
const camera = sensor({ id: env("CAMERA_ID", "cam-lviv-01"), type: "camera", unit: "bytes", intervalMs: CAMERA_PERIOD_S * 1000, lat: 49.8425, lon: 24.0321, base: 0, noise: 0 });

const stats = new Map<string, Stats>();
const statsFor = (id: string): Stats => {
  if (!stats.has(id)) stats.set(id, { sent: 0, errors: 0 });
  return stats.get(id)!;
};

const log = (msg: string) => console.log(`${new Date().toISOString()} ${msg}`);

const nextValue = (s: Sensor): number => {
  const gauss = Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());
  s.current += gauss * s.noise + (s.base - s.current) * 0.05;
  let value = s.current;
  if (Math.random() < ANOMALY_CHANCE) value += (Math.random() < 0.5 ? -1 : 1) * s.noise * 40;
  return Math.round(value * 100) / 100;
};

const message = (s: Sensor, value: number, extra: Record<string, unknown> = {}) => ({
  sensor_id: s.id,
  sensor_type: s.type,
  value,
  unit: s.unit,
  location: { lat: s.lat, lon: s.lon },
  measured_at: new Date().toISOString(),
  ...extra,
});

const post = async (path: string, body: unknown) =>
  fetch(`${API_URL}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": API_KEY },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });

// 429 and 5xx are temporary (for example, Lambda is still starting), so the sensor retries up to 2 times.
const postWithRetry = async (path: string, body: unknown) => {
  for (let attempt = 1; ; attempt++) {
    const res = await post(path, body);
    if ((res.status !== 429 && res.status < 500) || attempt === 3) return res;
    await res.arrayBuffer();
    await new Promise((r) => setTimeout(r, 200 * attempt));
  }
};

const send = async (s: Sensor, body: unknown): Promise<void> => {
  const st = statsFor(s.id);
  try {
    const res = await postWithRetry("/ingest", body);
    if (res.status === 202) {
      st.sent++;
      await res.arrayBuffer();
    } else {
      st.errors++;
      log(`${s.id}: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
    }
  } catch (err) {
    st.errors++;
    log(`${s.id}: ${(err as Error).message}`);
  }
};

const runSensor = async (s: Sensor, stop: AbortSignal): Promise<void> => {
  const inFlight = new Set<Promise<void>>();
  let next = performance.now();
  while (!stop.aborted) {
    const p = send(s, message(s, nextValue(s)));
    inFlight.add(p);
    p.finally(() => inFlight.delete(p));
    next += s.intervalMs;
    await new Promise((r) => setTimeout(r, Math.max(0, next - performance.now())));
  }
  await Promise.all(inFlight);
};

const makePng = (width = 480, height = 360): Buffer => {
  const phase = Math.random() * Math.PI * 2;
  const raw = Buffer.alloc((width * 3 + 1) * height);
  let i = 0;
  for (let y = 0; y < height; y++) {
    raw[i++] = 0;
    for (let x = 0; x < width; x++) {
      raw[i++] = 127 + 120 * Math.sin(x / 40 + phase);
      raw[i++] = 127 + 120 * Math.sin(y / 30 + phase);
      raw[i++] = Math.floor(Math.random() * 256);
    }
  }
  const chunk = (tag: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(tag), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
};

const snapshot = async (s: Sensor): Promise<void> => {
  const st = statsFor(s.id);
  try {
    const image = makePng();
    const res = await postWithRetry("/uploads", { sensor_id: s.id, content_type: "image/png" });
    if (!res.ok) throw new Error(`upload-url HTTP ${res.status}`);
    const { upload_url, object_key } = (await res.json()) as { upload_url: string; object_key: string };
    const put = await fetch(upload_url, { method: "PUT", headers: { "content-type": "image/png" }, body: new Uint8Array(image) });
    if (!put.ok) throw new Error(`S3 PUT HTTP ${put.status}`);
    await send(s, message(s, image.length, { object_key }));
    log(`${s.id}: snapshot ${image.length} bytes -> ${object_key}`);
  } catch (err) {
    st.errors++;
    log(`${s.id}: ${(err as Error).message}`);
  }
};

const runCamera = async (s: Sensor, stop: AbortSignal): Promise<void> => {
  while (!stop.aborted) {
    await snapshot(s);
    await new Promise((r) => {
      const t = setTimeout(r, s.intervalMs);
      stop.addEventListener("abort", () => (clearTimeout(t), r(null)), { once: true });
    });
  }
};

const report = (prefix: string) => {
  let sent = 0;
  let errors = 0;
  const parts: string[] = [];
  for (const [id, st] of stats) {
    sent += st.sent;
    errors += st.errors;
    parts.push(`${id}=${st.sent}/${st.errors}`);
  }
  log(`${prefix}: sent=${sent} errors=${errors} (${parts.join(" ")})`);
};

const main = async () => {
  const controller = new AbortController();
  const stop = () => controller.abort();
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  setTimeout(stop, DURATION_S * 1000);

  const active = CAMERA_ENABLED ? [...sensors, camera] : sensors;
  active.forEach((s) => statsFor(s.id));
  log(`start ${API_URL} for ${DURATION_S}s: ${active.map((s) => `${s.id}(${s.type}, ${s.intervalMs}ms)`).join(", ")}`);
  const timer = setInterval(() => report("progress"), 10_000);

  await Promise.all([
    ...sensors.map((s) => runSensor(s, controller.signal)),
    ...(CAMERA_ENABLED ? [runCamera(camera, controller.signal)] : []),
  ]);
  clearInterval(timer);
  report("done");
};

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
