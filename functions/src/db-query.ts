import { query } from "./db.js";

const REPORTS: Record<string, string> = {
  summary: `SELECT sensor_type, status, count(*)::int AS rows, min(measured_at) AS first, max(measured_at) AS last
              FROM measurements GROUP BY sensor_type, status ORDER BY sensor_type, status`,
  latest: `SELECT sensor_id, sensor_type, value, unit, raw_value, raw_unit, status, delta, measured_at
             FROM measurements ORDER BY processed_at DESC LIMIT 10`,
  anomalies: `SELECT sensor_id, value, unit, delta, status, measured_at
                FROM measurements WHERE status <> 'ok' ORDER BY measured_at DESC LIMIT 20`,
  duplicates: `SELECT sensor_id, measured_at, count(*)::int AS copies
                 FROM measurements GROUP BY sensor_id, measured_at HAVING count(*) > 1`,
  schema: `SELECT column_name, data_type, is_nullable FROM information_schema.columns
            WHERE table_name = 'measurements' ORDER BY ordinal_position`,
  indexes: `SELECT indexname, indexdef FROM pg_indexes WHERE tablename = 'measurements'`,
};

export const handler = async (event: { report?: string }) => {
  const name = event.report ?? "summary";
  const sql = REPORTS[name];
  if (!sql) return { error: `unknown report, use one of: ${Object.keys(REPORTS).join(", ")}` };
  const res = await query(sql);
  return { report: name, rows: res.rows };
};
