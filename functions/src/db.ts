import mysql from "mysql2/promise";
import { GetParameterCommand, SSMClient } from "@aws-sdk/client-ssm";

const ssm = new SSMClient({});

const SCHEMA = `
CREATE TABLE IF NOT EXISTS measurements (
  id           BIGINT AUTO_INCREMENT PRIMARY KEY,
  sensor_id    VARCHAR(64)  NOT NULL,
  sensor_type  ENUM('temperature', 'humidity', 'illuminance', 'camera') NOT NULL,
  value        DOUBLE       NOT NULL,
  unit         VARCHAR(16)  NOT NULL,
  raw_value    DOUBLE       NOT NULL,
  raw_unit     VARCHAR(16)  NOT NULL,
  lat          DOUBLE       NOT NULL,
  lon          DOUBLE       NOT NULL,
  measured_at  DATETIME(3)  NOT NULL,
  status       ENUM('ok', 'out_of_range', 'anomaly') NOT NULL,
  delta        DOUBLE       NULL,
  object_key   VARCHAR(256) NULL,
  message_id   VARCHAR(64)  NOT NULL,
  processed_at DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  UNIQUE KEY measurements_sensor_time_uq (sensor_id, measured_at),
  KEY measurements_type_status_idx (sensor_type, status, measured_at)
)`;

// Connect once per Lambda container: read the password from SSM, create the table if it is missing.
const connect = async () => {
  const res = await ssm.send(new GetParameterCommand({ Name: process.env.DB_PASSWORD_PARAM, WithDecryption: true }));
  const pool = mysql.createPool({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT ?? 3306),
    database: process.env.DB_NAME,
    user: process.env.DB_USER,
    password: res.Parameter!.Value!,
    ssl: { rejectUnauthorized: true },
    connectionLimit: 1,
    connectTimeout: 5_000,
    dateStrings: true,
  });
  await pool.query(SCHEMA);
  return pool;
};

let ready: Promise<mysql.Pool> | undefined;

const getPool = () => {
  ready ??= connect().catch((err) => {
    ready = undefined;
    throw err;
  });
  return ready;
};

// MySQL DATETIME has no time zone: we always store UTC as "2026-12-01 10:00:00.000".
const toMysqlTime = (iso: string) => iso.slice(0, 23).replace("T", " ");
const toIsoTime = (value: string) => `${value.replace(" ", "T")}Z`;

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
  const pool = await getPool();
  const [rows] = await pool.query<mysql.RowDataPacket[]>(
    `SELECT value FROM measurements WHERE sensor_id = ? AND measured_at < ? ORDER BY measured_at DESC LIMIT 1`,
    [sensorId, toMysqlTime(before)],
  );
  return rows[0]?.value ?? null;
};

// Returns false when this sensor already has a row with the same measured_at (duplicate message).
export const insertMeasurement = async (row: Row): Promise<boolean> => {
  const pool = await getPool();
  try {
    await pool.query(
      `INSERT INTO measurements (sensor_id, sensor_type, value, unit, raw_value, raw_unit,
                                 lat, lon, measured_at, status, delta, object_key, message_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [row.sensor_id, row.sensor_type, row.value, row.unit, row.raw_value, row.raw_unit,
       row.lat, row.lon, toMysqlTime(row.measured_at), row.status, row.delta, row.object_key, row.message_id],
    );
    return true;
  } catch (err) {
    if ((err as { code?: string }).code === "ER_DUP_ENTRY") return false;
    throw err;
  }
};

export const history = async (sensorId: string, from: string, to: string, limit: number) => {
  const pool = await getPool();
  const [rows] = await pool.query<mysql.RowDataPacket[]>(
    `SELECT sensor_id, sensor_type, value, unit, raw_value, raw_unit, lat, lon,
            measured_at, status, delta, object_key
       FROM measurements
      WHERE sensor_id = ? AND measured_at BETWEEN ? AND ?
      ORDER BY measured_at DESC
      LIMIT ?`,
    [sensorId, toMysqlTime(from), toMysqlTime(to), limit],
  );
  return rows.map(({ lat, lon, measured_at, ...rest }) => ({
    ...rest,
    location: { lat, lon },
    measured_at: toIsoTime(measured_at),
  }));
};
