export type SensorType = "temperature" | "humidity" | "illuminance" | "camera";
export type Status = "ok" | "out_of_range" | "anomaly";

export interface Measurement {
  sensor_id: string;
  sensor_type: SensorType;
  value: number;
  unit: string;
  location: { lat: number; lon: number };
  measured_at: string;
  object_key?: string;
}

export interface Processed {
  value: number;
  unit: string;
  status: Status;
  delta: number | null;
}

export class InvalidMeasurement extends Error {}

export interface Context {
  objectSize(key: string): Promise<number>;
}

type Rule = (m: Measurement, previous: number | null, ctx: Context) => Promise<Processed>;

const round = (v: number) => Math.round(v * 1000) / 1000;

const evaluate = (value: number, unit: string, previous: number | null, min: number, max: number, maxJump: number): Processed => {
  const delta = previous === null ? null : round(value - previous);
  let status: Status = "ok";
  if (value < min || value > max) status = "out_of_range";
  else if (delta !== null && Math.abs(delta) > maxJump) status = "anomaly";
  return { value, unit, status, delta };
};

const temperatureToC: Record<string, (v: number) => number> = {
  "°C": (v) => v,
  C: (v) => v,
  "°F": (v) => ((v - 32) * 5) / 9,
  F: (v) => ((v - 32) * 5) / 9,
  K: (v) => v - 273.15,
};

const humidityToPercent: Record<string, (v: number) => number> = {
  "%": (v) => v,
  "%RH": (v) => v,
  ratio: (v) => v * 100,
};

const illuminanceToLux: Record<string, number> = { lx: 1, lux: 1, klx: 1000, fc: 10.764 };

const convert = <T>(table: Record<string, T>, m: Measurement): T => {
  const conversion = table[m.unit];
  if (conversion === undefined) throw new InvalidMeasurement(`unknown ${m.sensor_type} unit "${m.unit}"`);
  return conversion;
};

export const MAX_IMAGE_BYTES = 1024 * 1024;

export const rules: Record<SensorType, Rule> = {
  temperature: async (m, prev) => evaluate(round(convert(temperatureToC, m)(m.value)), "°C", prev, -40, 85, 5),

  humidity: async (m, prev) => evaluate(round(convert(humidityToPercent, m)(m.value)), "%", prev, 0, 100, 10),

  illuminance: async (m, prev) => {
    const lux = round(m.value * convert(illuminanceToLux, m));
    const maxJump = prev === null ? Infinity : Math.max(100, Math.abs(prev) * 0.5);
    return evaluate(lux, "lx", prev, 0, 120_000, maxJump);
  },

  camera: async (m, prev, ctx) => {
    if (!m.object_key) throw new InvalidMeasurement("camera message without object_key");
    const size = await ctx.objectSize(m.object_key);
    return evaluate(size, "bytes", prev, 1, MAX_IMAGE_BYTES, Infinity);
  },
};

export const normalizeTime = (iso: string): string => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) throw new InvalidMeasurement(`invalid measured_at "${iso}"`);
  return date.toISOString();
};
