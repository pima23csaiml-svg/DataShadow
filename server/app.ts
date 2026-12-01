import Fastify, { type FastifyInstance } from "fastify";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import { registerApiRoutes, type MetadataLogEntry } from "@server/routes/api";

export interface BuildServerOptions {
  metadataLogSink?: MetadataLogEntry[];
  corsOrigin?: string | boolean;
}

export async function buildServer(
  options: BuildServerOptions = {}
): Promise<FastifyInstance> {
  // logger: false disables all default request/body logging so raw bodies are never logged.
  const app = Fastify({
    logger: false,
    bodyLimit: 16 * 1024
  });

  await app.register(cors, {
    origin: options.corsOrigin ?? true,
    methods: ["GET", "POST", "OPTIONS"]
  });

  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", "data:"],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"]
      }
    }
  });

  await registerApiRoutes(app, options.metadataLogSink);

  return app;
}
