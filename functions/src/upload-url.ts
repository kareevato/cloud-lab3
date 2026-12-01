import type { APIGatewayProxyEvent, APIGatewayProxyResult } from "aws-lambda";
import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { randomUUID } from "node:crypto";

const s3 = new S3Client({});
const BUCKET = process.env.BUCKET!;
const UPLOAD_URL_TTL = Number(process.env.UPLOAD_URL_TTL ?? 300);
const EXTENSIONS: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg" };

const json = (statusCode: number, body: unknown): APIGatewayProxyResult => ({
  statusCode,
  headers: { "content-type": "application/json; charset=utf-8" },
  body: JSON.stringify(body),
});

export const handler = async (event: APIGatewayProxyEvent): Promise<APIGatewayProxyResult> => {
  let body: { sensor_id?: unknown; content_type?: unknown };
  try {
    body = JSON.parse(event.body ?? "{}");
  } catch {
    return json(400, { errors: ["body is not valid JSON"] });
  }
  const sensorId = body.sensor_id;
  const contentType = typeof body.content_type === "string" ? body.content_type : "image/png";
  const errors: string[] = [];
  if (typeof sensorId !== "string" || !/^[A-Za-z0-9_.-]{1,64}$/.test(sensorId)) errors.push("sensor_id must match [A-Za-z0-9_.-]{1,64}");
  if (!(contentType in EXTENSIONS)) errors.push(`content_type must be one of ${Object.keys(EXTENSIONS).join(", ")}`);
  if (errors.length) return json(400, { errors });

  const now = new Date().toISOString();
  const key = `camera/${sensorId}/${now.slice(0, 10)}/${now.slice(11, 19).replaceAll(":", "")}-${randomUUID().slice(0, 8)}.${EXTENSIONS[contentType]}`;
  const uploadUrl = await getSignedUrl(s3, new PutObjectCommand({ Bucket: BUCKET, Key: key, ContentType: contentType }), {
    expiresIn: UPLOAD_URL_TTL,
  });
  return json(200, { upload_url: uploadUrl, object_key: key, expires_in: UPLOAD_URL_TTL });
};
