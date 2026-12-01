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

export interface Result {
  value: number;
  unit: string;
  status: Status;
  delta: number | null;
}

export const MAX_IMAGE_BYTES = 1024 * 1024;

const round = (v: number) => Math.round(v * 1000) / 1000;

const check = (value: number, unit: string, previous: number | null, min: number, max: number, maxJump: number): Result => {
  const delta = previous === null ? null : round(value - previous);
  let status: Status = "ok";
  if (value < min || value > max) {
    status = "out_of_range";
  } else if (delta !== null && Math.abs(delta) > maxJump) {
    status = "anomaly";
  }
  return { value, unit, status, delta };
};

const toCelsius = (value: number, unit: string) => {
  if (unit === "°C" || unit === "C") return value;
  if (unit === "°F" || unit === "F") return ((value - 32) * 5) / 9;
  if (unit === "K") return value - 273.15;
  throw new Error(`unknown temperature unit "${unit}"`);
};

const toPercent = (value: number, unit: string) => {
  if (unit === "%" || unit === "%RH") return value;
  if (unit === "ratio") return value * 100;
  throw new Error(`unknown humidity unit "${unit}"`);
};

const toLux = (value: number, unit: string) => {
  if (unit === "lx" || unit === "lux") return value;
  if (unit === "klx") return value * 1000;
  if (unit === "fc") return value * 10.764;
  throw new Error(`unknown illuminance unit "${unit}"`);
};

const processTemperature = (m: Measurement, previous: number | null) => {
  const celsius = round(toCelsius(m.value, m.unit));
  return check(celsius, "°C", previous, -40, 85, 5);
};

const processHumidity = (m: Measurement, previous: number | null) => {
  const percent = round(toPercent(m.value, m.unit));
  return check(percent, "%", previous, 0, 100, 10);
};

const processIlluminance = (m: Measurement, previous: number | null) => {
  const lux = round(toLux(m.value, m.unit));
  const maxJump = previous === null ? Infinity : Math.max(100, Math.abs(previous) * 0.5);
  return check(lux, "lx", previous, 0, 120_000, maxJump);
};

const processCamera = (m: Measurement, previous: number | null, imageSize: number) => {
  return check(imageSize, "bytes", previous, 1, MAX_IMAGE_BYTES, Infinity);
};

export const processMeasurement = (m: Measurement, previous: number | null, imageSize: number): Result => {
  if (m.sensor_type === "temperature") return processTemperature(m, previous);
  if (m.sensor_type === "humidity") return processHumidity(m, previous);
  if (m.sensor_type === "illuminance") return processIlluminance(m, previous);
  if (m.sensor_type === "camera") return processCamera(m, previous, imageSize);
  throw new Error(`unknown sensor_type "${m.sensor_type}"`);
};

export const normalizeTime = (iso: string): string => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) throw new Error(`invalid measured_at "${iso}"`);
  return date.toISOString();
};
