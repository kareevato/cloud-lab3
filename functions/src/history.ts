import type { APIGatewayProxyEvent, APIGatewayProxyResult } from "aws-lambda";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, QueryCommand } from "@aws-sdk/lib-dynamodb";
import { GetObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { history } from "./db.js";

const dynamo = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const s3 = new S3Client({});
const RAW_TABLE = process.env.RAW_TABLE!;
const BUCKET = process.env.BUCKET!;
const READ_URL_TTL = Number(process.env.READ_URL_TTL ?? 600);
const MAX_LIMIT = 1000;

const json = (statusCode: number, body: unknown): APIGatewayProxyResult => ({
  statusCode,
  headers: { "content-type": "application/json; charset=utf-8" },
  body: JSON.stringify(body),
});

const parseTime = (value: string | undefined, fallback: Date): Date => {
  if (value === undefined) return fallback;
  if (!/(Z|[+-]00:?00)$/.test(value)) throw new Error(`"${value}" must be ISO 8601 in UTC`);
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new Error(`"${value}" is not a valid ISO 8601 time`);
  return date;
};

const fromDynamo = async (sensorId: string, from: string, to: string, limit: number) => {
  const res = await dynamo.send(
    new QueryCommand({
      TableName: RAW_TABLE,
      KeyConditionExpression: "sensor_id = :id AND measured_at BETWEEN :from AND :to",
      ExpressionAttributeValues: { ":id": sensorId, ":from": from, ":to": to },
      ScanIndexForward: false,
      Limit: limit,
    }),
  );
  return res.Items ?? [];
};

export const handler = async (event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> => {
  const sensorId = event.pathParameters?.sensor_id ?? "";
  const qs = event.queryStringParameters ?? {};
  let from: Date, to: Date;
  try {
    to = parseTime(qs.to, new Date());
    from = parseTime(qs.from, new Date(to.getTime() - 3600_000));
  } catch (err) {
    return json(400, { errors: [(err as Error).message] });
  }
  const limit = Number(qs.limit ?? 100);
  const source = qs.source ?? "rds";
  const errors: string[] = [];
  if (from > to) errors.push("from must be earlier than to");
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) errors.push(`limit must be an integer 1..${MAX_LIMIT}`);
  if (source !== "rds" && source !== "dynamodb") errors.push("source must be rds or dynamodb");
  if (errors.length) return json(400, { errors });

  const items: Record<string, unknown>[] =
    source === "rds"
      ? await history(sensorId, from.toISOString(), to.toISOString(), limit)
      : await fromDynamo(sensorId, from.toISOString(), to.toISOString(), limit);

  await Promise.all(
    items.map(async (item) => {
      if (typeof item.object_key === "string") {
        item.image_url = await getSignedUrl(s3, new GetObjectCommand({ Bucket: BUCKET, Key: item.object_key }), { expiresIn: READ_URL_TTL });
      } else {
        delete item.object_key;
      }
    }),
  );
  return json(200, items);
};
