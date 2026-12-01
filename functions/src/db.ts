import pg from "pg";
import { GetParameterCommand, SSMClient } from "@aws-sdk/client-ssm";

const ssm = new SSMClient({});

const getPassword = async () => {
  const res = await ssm.send(new GetParameterCommand({ Name: process.env.DB_PASSWORD_PARAM, WithDecryption: true }));
  return res.Parameter!.Value!;
};

const pool = new pg.Pool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT ?? 5432),
  database: process.env.DB_NAME,
  user: process.env.DB_USER,
  password: getPassword,
  ssl: { rejectUnauthorized: true },
  max: 1,
  idleTimeoutMillis: 60_000,
  connectionTimeoutMillis: 5_000,
});

const SCHEMA = `
BEGIN;
SELECT pg_advisory_xact_lock(3003);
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
COMMIT;
`;

let schemaReady = false;

export const ensureSchema = async () => {
  if (schemaReady) return;
  try {
    await pool.query(SCHEMA);
  } catch (err) {
    await pool.query("ROLLBACK").catch(() => {});
    throw err;
  }
  schemaReady = true;
};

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

export const insertMeasurement = async (row: Row): Promise<boolean> => {
  const res = await query(
    `INSERT INTO measurements (sensor_id, sensor_type, value, unit, raw_value, raw_unit,
                               lat, lon, measured_at, status, delta, object_key, message_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
     ON CONFLICT (sensor_id, measured_at) DO NOTHING`,
    [row.sensor_id, row.sensor_type, row.value, row.unit, row.raw_value, row.raw_unit,
     row.lat, row.lon, row.measured_at, row.status, row.delta, row.object_key, row.message_id],
  );
  return res.rowCount === 1;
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
