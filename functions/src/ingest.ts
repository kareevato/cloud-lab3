import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from "aws-lambda";
import { SendMessageCommand, SQSClient } from "@aws-sdk/client-sqs";
import { hasValidKey, json } from "./http.js";

const sqs = new SQSClient({});
const QUEUE_URL = process.env.QUEUE_URL!;

const FIELDS = ["sensor_id", "sensor_type", "value", "unit", "location", "measured_at", "object_key"];
const SENSOR_TYPES = ["temperature", "humidity", "illuminance", "camera"];
const SENSOR_ID = /^[A-Za-z0-9_.-]{1,64}$/;
const UTC_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?(Z|\+00:00)$/;

const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

// Checks the message shape only. Units and value ranges are checked later by the processor.
const validate = (m: Record<string, any>): string[] => {
  const errors: string[] = [];
  for (const key of Object.keys(m)) {
    if (!FIELDS.includes(key)) errors.push(`unknown field "${key}"`);
  }
  if (typeof m.sensor_id !== "string" || !SENSOR_ID.test(m.sensor_id)) errors.push("sensor_id must match [A-Za-z0-9_.-]{1,64}");
  if (!SENSOR_TYPES.includes(m.sensor_type)) errors.push(`sensor_type must be one of ${SENSOR_TYPES.join(", ")}`);
  if (!isNumber(m.value)) errors.push("value must be a number");
  if (typeof m.unit !== "string" || m.unit.length < 1 || m.unit.length > 16) errors.push("unit must be a string of 1..16 characters");
  const loc = m.location;
  if (typeof loc !== "object" || loc === null || Object.keys(loc).length !== 2) errors.push("location must be {lat, lon}");
  else {
    if (!isNumber(loc.lat) || loc.lat < -90 || loc.lat > 90) errors.push("location.lat must be -90..90");
    if (!isNumber(loc.lon) || loc.lon < -180 || loc.lon > 180) errors.push("location.lon must be -180..180");
  }
  if (typeof m.measured_at !== "string" || !UTC_TIME.test(m.measured_at)) errors.push("measured_at must be ISO 8601 in UTC");
  if (m.object_key !== undefined && (typeof m.object_key !== "string" || !m.object_key.startsWith("images/") || m.object_key.length > 256)) {
    errors.push("object_key must start with images/");
  }
  return errors;
};

export const handler = async (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyStructuredResultV2> => {
  if (!(await hasValidKey(event))) return json(403, { message: "Forbidden" });

  let body: unknown;
  try {
    const text = event.isBase64Encoded ? Buffer.from(event.body ?? "", "base64").toString() : event.body ?? "";
    body = JSON.parse(text);
  } catch {
    return json(400, { errors: ["body is not valid JSON"] });
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) return json(400, { errors: ["body must be a JSON object"] });

  const errors = validate(body as Record<string, any>);
  if (errors.length) return json(400, { errors });

  const res = await sqs.send(new SendMessageCommand({ QueueUrl: QUEUE_URL, MessageBody: JSON.stringify(body) }));
  return json(202, { message_id: res.MessageId });
};
