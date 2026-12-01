import pg from "pg";

const pool = new pg.Pool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT ?? 5432),
  database: process.env.DB_NAME,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  ssl: { rejectUnauthorized: true },
  max: 1,
  idleTimeoutMillis: 60_000,
  connectionTimeoutMillis: 5_000,
});

const SCHEMA = `
CREATE TABLE IF NOT EXISTS measurements (
  id           BIGSERIAL PRIMARY KEY,
  sensor_id    TEXT             NOT NULL,
  sensor_type  TEXT             NOT NULL CHECK (sensor_type IN ('temperature', 'humidity', 'illuminance', 'camera')),
  value        DOUBLE PRECISION NOT NULL,
  unit         TEXT             NOT NULL,
  raw_value    DOUBLE PRECISION NOT NULL,
  raw_unit     TEXT             NOT NULL,
  lat          DOUBLE PRECISION NOT NULL,
  lon          DOUBLE PRECISION NOT NULL,
  measured_at  TIMESTAMPTZ      NOT NULL,
  status       TEXT             NOT NULL CHECK (status IN ('ok', 'out_of_range', 'anomaly')),
  delta        DOUBLE PRECISION,
  object_key   TEXT,
  message_id   TEXT             NOT NULL,
  processed_at TIMESTAMPTZ      NOT NULL DEFAULT now(),
  CONSTRAINT measurements_sensor_time_uq UNIQUE (sensor_id, measured_at)
);
CREATE INDEX IF NOT EXISTS measurements_type_status_idx ON measurements (sensor_type, status, measured_at DESC);
`;

let schemaReady: Promise<void> | null = null;

export const ensureSchema = () => (schemaReady ??= pool.query(SCHEMA).then(() => undefined));

export const query = async <T extends pg.QueryResultRow>(sql: string, params: unknown[] = []) => {
  await ensureSchema();
  return pool.query<T>(sql, params);
};

export interface Row {
  sensor_id: string;
  sensor_type: string;
  value: number;
  unit: string;
  raw_value: number;
  raw_unit: string;
  lat: number;
  lon: number;
  measured_at: string;
  status: string;
  delta: number | null;
  object_key: string | null;
  message_id: string;
}

export const previousValue = async (sensorId: string, before: string): Promise<number | null> => {
  const res = await query<{ value: number }>(
    `SELECT value FROM measurements WHERE sensor_id = $1 AND measured_at < $2 ORDER BY measured_at DESC LIMIT 1`,
    [sensorId, before],
  );
  return res.rows[0]?.value ?? null;
};

const COLUMNS = [
  "sensor_id", "sensor_type", "value", "unit", "raw_value", "raw_unit",
  "lat", "lon", "measured_at", "status", "delta", "object_key", "message_id",
] as const;

export const insertMeasurements = async (rows: Row[]): Promise<number> => {
  if (rows.length === 0) return 0;
  const values: unknown[] = [];
  const tuples = rows.map((row, i) => {
    COLUMNS.forEach((c) => values.push(row[c]));
    return `(${COLUMNS.map((_, j) => `$${i * COLUMNS.length + j + 1}`).join(", ")})`;
  });
  const res = await query(
    `INSERT INTO measurements (${COLUMNS.join(", ")}) VALUES ${tuples.join(", ")}
     ON CONFLICT (sensor_id, measured_at) DO NOTHING`,
    values,
  );
  return res.rowCount ?? 0;
};

export const history = async (sensorId: string, from: string, to: string, limit: number) => {
  const res = await query(
    `SELECT sensor_id, sensor_type, value, unit, raw_value, raw_unit,
            json_build_object('lat', lat, 'lon', lon) AS location,
            to_char(measured_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS measured_at,
            status, delta, object_key
       FROM measurements
      WHERE sensor_id = $1 AND measured_at BETWEEN $2 AND $3
      ORDER BY measured_at DESC
      LIMIT $4`,
    [sensorId, from, to, limit],
  );
  return res.rows;
};
