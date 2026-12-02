import type { SQSBatchResponse, SQSEvent, SQSRecord } from "aws-lambda";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, PutCommand } from "@aws-sdk/lib-dynamodb";
import { HeadObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { insertMeasurement, previousValue } from "./db.js";
import { normalizeTime, processMeasurement, type Measurement } from "./rules.js";

const dynamo = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const s3 = new S3Client({});
const RAW_TABLE = process.env.RAW_TABLE!;
const BUCKET = process.env.BUCKET!;

const getImageSize = async (m: Measurement) => {
  if (!m.object_key) throw new Error("camera message without object_key");
  if (!m.object_key.startsWith(`images/${m.sensor_id}/`)) {
    throw new Error(`object_key "${m.object_key}" does not belong to ${m.sensor_id}`);
  }
  const head = await s3.send(new HeadObjectCommand({ Bucket: BUCKET, Key: m.object_key }));
  return head.ContentLength ?? 0;
};

const processRecord = async (record: SQSRecord): Promise<boolean> => {
  const m = JSON.parse(record.body) as Measurement;
  m.measured_at = normalizeTime(m.measured_at);

  const previous = await previousValue(m.sensor_id, m.measured_at);
  const imageSize = m.sensor_type === "camera" ? await getImageSize(m) : 0;
  const result = processMeasurement(m, previous, imageSize);

  if (result.status !== "ok") {
    console.warn(`${result.status} ${m.sensor_id}: ${result.value}${result.unit}, delta=${result.delta}`);
  }

  await dynamo.send(
    new PutCommand({
      TableName: RAW_TABLE,
      Item: {
        ...m,
        message_id: record.messageId,
        received_at: new Date(Number(record.attributes.SentTimestamp)).toISOString(),
      },
    }),
  );

  return insertMeasurement({
    sensor_id: m.sensor_id,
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
};

export const handler = async (event: SQSEvent): Promise<SQSBatchResponse> => {
  const failures: SQSBatchResponse["batchItemFailures"] = [];
  let inserted = 0;
  let duplicates = 0;

  for (const record of event.Records) {
    try {
      const isNew = await processRecord(record);
      if (isNew) inserted++;
      else duplicates++;
    } catch (err) {
      const attempt = record.attributes.ApproximateReceiveCount;
      console.error(`failed ${record.messageId} (attempt ${attempt}): ${(err as Error).message}`);
      failures.push({ itemIdentifier: record.messageId });
    }
  }

  console.log(JSON.stringify({ batch: event.Records.length, inserted, duplicates, failed: failures.length }));
  return { batchItemFailures: failures };
};
