import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from "aws-lambda";
import { GetParameterCommand, SSMClient } from "@aws-sdk/client-ssm";

const ssm = new SSMClient({});
let apiKey: string | undefined;

export const json = (statusCode: number, body: unknown): APIGatewayProxyStructuredResultV2 => ({
  statusCode,
  headers: { "content-type": "application/json; charset=utf-8" },
  body: JSON.stringify(body),
});

// The key is read from SSM once per Lambda container and compared with the x-api-key header.
export const hasValidKey = async (event: APIGatewayProxyEventV2) => {
  if (!apiKey) {
    const res = await ssm.send(new GetParameterCommand({ Name: process.env.API_KEY_PARAM, WithDecryption: true }));
    apiKey = res.Parameter!.Value!;
  }
  return event.headers["x-api-key"] === apiKey;
};
