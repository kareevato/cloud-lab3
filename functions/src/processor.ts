import type { SQSBatchResponse, SQSEvent, SQSRecord } from "aws-lambda";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { BatchWriteCommand, DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { HeadObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { insertMeasurements, previousValue, type Row } from "./db.js";
import { InvalidMeasurement, normalizeTime, rules, type Context, type Measurement } from "./rules.js";

const dynamo = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const s3 = new S3Client({});
const RAW_TABLE = process.env.RAW_TABLE!;
const BUCKET = process.env.BUCKET!;

const ctx: Context = {
  objectSize: async (key) => {
    const head = await s3.send(new HeadObjectCommand({ Bucket: BUCKET, Key: key }));
    return head.ContentLength ?? 0;
  },
};

const parse = (record: SQSRecord): Measurement => {
  const m = JSON.parse(record.body) as Measurement;
  if (!(m.sensor_type in rules)) throw new InvalidMeasurement(`unknown sensor_type "${m.sensor_type}"`);
  return { ...m, measured_at: normalizeTime(m.measured_at) };
};

const saveRaw = async (items: Record<string, unknown>[]) => {
  const unique = [...new Map(items.map((i) => [`${i.sensor_id}|${i.measured_at}`, i])).values()];
  for (let i = 0; i < unique.length; i += 25) {
    let request: Record<string, { PutRequest: { Item: Record<string, unknown> } }[]> | undefined = {
      [RAW_TABLE]: unique.slice(i, i + 25).map((Item) => ({ PutRequest: { Item } })),
    };
    for (let attempt = 0; request && Object.keys(request).length > 0 && attempt < 5; attempt++) {
      const res = await dynamo.send(new BatchWriteCommand({ RequestItems: request }));
      request = res.UnprocessedItems as typeof request;
      if (request && Object.keys(request).length > 0) await new Promise((r) => setTimeout(r, 100 * 2 ** attempt));
    }
    if (request && Object.keys(request).length > 0) throw new Error("DynamoDB unprocessed items left");
  }
};

export const handler = async (event: SQSEvent): Promise<SQSBatchResponse> => {
  const failed = new Set<string>();
  const bySensor = new Map<string, { record: SQSRecord; m: Measurement }[]>();

  for (const record of event.Records) {
    try {
      const m = parse(record);
      bySensor.set(m.sensor_id, [...(bySensor.get(m.sensor_id) ?? []), { record, m }]);
    } catch (err) {
      console.error(`parse failed ${record.messageId}: ${(err as Error).message} body=${record.body.slice(0, 300)}`);
      failed.add(record.messageId);
    }
  }

  const rows: Row[] = [];
  const raw: Record<string, unknown>[] = [];
  const counts: Record<string, number> = {};

  for (const [sensorId, items] of bySensor) {
    items.sort((a, b) => a.m.measured_at.localeCompare(b.m.measured_at));
    let previous = await previousValue(sensorId, items[0].m.measured_at);
    for (const { record, m } of items) {
      try {
        const result = await rules[m.sensor_type](m, previous, ctx);
        previous = result.value;
        counts[`${m.sensor_type}:${result.status}`] = (counts[`${m.sensor_type}:${result.status}`] ?? 0) + 1;
        if (result.status !== "ok") {
          console.warn(`${result.status.toUpperCase()} ${sensorId} ${result.value}${result.unit} raw=${m.value}${m.unit} delta=${result.delta} at ${m.measured_at}`);
        }
        rows.push({
          sensor_id: sensorId,
          sensor_type: m.sensor_type,
          value: result.value,
          unit: result.unit,
          raw_value: m.value,
          raw_unit: m.unit,
          lat: m.location.lat,
          lon: m.location.lon,
          measured_at: m.measured_at,
          status: result.status,
          delta: result.delta,
          object_key: m.object_key ?? null,
          message_id: record.messageId,
        });
        raw.push({ ...m, message_id: record.messageId, received_at: new Date().toISOString() });
      } catch (err) {
        console.error(`processing failed ${record.messageId} (${sensorId}/${m.sensor_type}): ${(err as Error).message}`);
        failed.add(record.messageId);
      }
    }
  }

  let inserted = 0;
  if (rows.length > 0) {
    try {
      await saveRaw(raw);
      inserted = await insertMeasurements(rows);
    } catch (err) {
      console.error(`storage failed, batch will be retried: ${(err as Error).message}`);
      rows.forEach((r) => failed.add(r.message_id));
    }
  }

  console.log(JSON.stringify({ batch: event.Records.length, processed: rows.length, inserted, duplicates: rows.length - inserted, failed: failed.size, counts }));
  return { batchItemFailures: [...failed].map((itemIdentifier) => ({ itemIdentifier })) };
};
