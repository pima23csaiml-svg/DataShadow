import type { FastifyInstance } from "fastify";
import { validateMatchRequestServer } from "@server/guards/serverPrivacyGuard";
import {
  GuardTestResponseSchema,
  HealthResponseSchema,
  MatchResponseSchema,
  RatesResponseSchema
} from "@server/schemas";
import { matchLendersFromBands } from "@server/services/matchingService";
import { getPublicDemoRates } from "@server/services/ratesService";

export interface MetadataLogEntry {
  timestamp: string;
  method: string;
  route: string;
  statusCode: number;
  schemaVersion: string;
  requestId?: string;
  errorCode?: string;
  durationMs: number;
}

export async function registerApiRoutes(
  app: FastifyInstance,
  metadataLogSink?: MetadataLogEntry[]
): Promise<void> {
  const recordMetadata = (entry: MetadataLogEntry) => {
    if (metadataLogSink) {
      metadataLogSink.push(entry);
    }
  };

  app.get("/api/health", async (_request, reply) => {
    const start = performance.now();
    const payload = HealthResponseSchema.parse({
      status: "ok",
      schemaVersion: "1",
      timestamp: new Date().toISOString()
    });
    recordMetadata({
      timestamp: payload.timestamp,
      method: "GET",
      route: "/api/health",
      statusCode: 200,
      schemaVersion: "1",
      durationMs: Number((performance.now() - start).toFixed(2))
    });
    return reply.code(200).send(payload);
  });

  app.get("/api/rates", async (_request, reply) => {
    const start = performance.now();
    const payload = RatesResponseSchema.parse(getPublicDemoRates());
    recordMetadata({
      timestamp: new Date().toISOString(),
      method: "GET",
      route: "/api/rates",
      statusCode: 200,
      schemaVersion: "1",
      durationMs: Number((performance.now() - start).toFixed(2))
    });
    return reply.code(200).send(payload);
  });

  app.post("/api/match", async (request, reply) => {
    const start = performance.now();
    const guard = validateMatchRequestServer(request.body);

    if (!guard.ok) {
      recordMetadata({
        timestamp: new Date().toISOString(),
        method: "POST",
        route: "/api/match",
        statusCode: 422,
        schemaVersion: "1",
        errorCode: guard.errorCode,
        durationMs: Number((performance.now() - start).toFixed(2))
      });
      return reply.code(422).send({
        errorCode: guard.errorCode,
        rejectedFieldNames: guard.rejectedFieldNames,
        message: guard.message
      });
    }

    const response = MatchResponseSchema.parse(matchLendersFromBands(guard.data));
    recordMetadata({
      timestamp: new Date().toISOString(),
      method: "POST",
      route: "/api/match",
      statusCode: 200,
      schemaVersion: guard.metadata.schemaVersion,
      requestId: guard.metadata.requestId,
      durationMs: Number((performance.now() - start).toFixed(2))
    });
    return reply.code(200).send(response);
  });

  app.post("/api/guard/test", async (request, reply) => {
    const start = performance.now();
    const guard = validateMatchRequestServer(request.body);

    if (!guard.ok) {
      const body = GuardTestResponseSchema.parse({
        accepted: false,
        schemaVersion: "1",
        errorCode: guard.errorCode,
        rejectedFieldNames: guard.rejectedFieldNames,
        message: guard.message
      });
      recordMetadata({
        timestamp: new Date().toISOString(),
        method: "POST",
        route: "/api/guard/test",
        statusCode: 422,
        schemaVersion: "1",
        errorCode: guard.errorCode,
        durationMs: Number((performance.now() - start).toFixed(2))
      });
      return reply.code(422).send(body);
    }

    const body = GuardTestResponseSchema.parse({
      accepted: true,
      schemaVersion: "1",
      requestId: guard.metadata.requestId,
      message: "Synthetic payload conforms to canonical v1 schema."
    });
    recordMetadata({
      timestamp: new Date().toISOString(),
      method: "POST",
      route: "/api/guard/test",
      statusCode: 200,
      schemaVersion: "1",
      requestId: guard.metadata.requestId,
      durationMs: Number((performance.now() - start).toFixed(2))
    });
    return reply.code(200).send(body);
  });
}
