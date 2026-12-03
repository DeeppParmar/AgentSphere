import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express } from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import yaml from 'yaml';
import { env } from './config/env.js';
import { ensureDbReady, rawQuery } from './db/pool.js';
import { agentsRouter } from './modules/agents/agents.routes.js';
import { approvalsRouter } from './modules/approvals/approvals.routes.js';
import { auditRouter } from './modules/audit/audit.routes.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { executionsRouter } from './modules/executions/executions.routes.js';
import { knowledgeRouter } from './modules/knowledge/knowledge.routes.js';
import { promptsRouter } from './modules/prompts/prompts.routes.js';
import { providersRouter } from './modules/providers/providers.routes.js';
import { tenantsRouter } from './modules/tenants/tenants.routes.js';
import { toolsRouter } from './modules/tools/tools.routes.js';
import { usageRouter } from './modules/usage/usage.routes.js';
import { errorHandler } from './utils/errors.js';
import { logger, metrics, renderPrometheusMetrics } from './utils/logger.js';

function resolveOpenApiPath(): string | null {
  const candidates = [
    path.resolve(process.cwd(), 'docs', 'openapi.yaml'),
    path.resolve(process.cwd(), '..', 'docs', 'openapi.yaml'),
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../docs/openapi.yaml'),
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../docs/openapi.yaml'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

export function createApp(): Express {
  const app = express();
  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: false,
    })
  );
  app.use(
    cors({
      origin: env.corsOrigin.split(',').map((s) => s.trim()),
      credentials: true,
    })
  );
  app.use(express.json({ limit: '6mb' }));
  app.use(cookieParser());

  // Correlation / Request ID & structured request logging
  app.use((req, res, next) => {
    const reqId = req.header('x-request-id') || `req-${crypto.randomUUID().slice(0, 12)}`;
    (req as express.Request & { requestId: string }).requestId = reqId;
    res.setHeader('X-Request-Id', reqId);
    metrics.httpRequestsTotal += 1;

    const start = Date.now();
    res.on('finish', () => {
      if (res.statusCode >= 500) metrics.httpErrorsTotal += 1;
      logger.info({
        requestId: reqId,
        method: req.method,
        path: req.originalUrl,
        status: res.statusCode,
        durationMs: Date.now() - start,
      });
    });
    next();
  });

  if (env.nodeEnv !== 'test') {
    app.use(
      '/api/',
      rateLimit({
        windowMs: 60_000,
        max: 300,
        standardHeaders: true,
        legacyHeaders: false,
      })
    );
  }

  // Health, readiness, metrics
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'agentsphere-api', runtime: env.isVercel ? 'vercel-serverless' : 'node' });
  });

  app.get('/api/ready', async (_req, res, next) => {
    try {
      await ensureDbReady();
      await rawQuery('SELECT 1');
      res.json({ status: 'ready', database: 'ok' });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/metrics', (_req, res) => {
    res.setHeader('Content-Type', 'text/plain; version=0.0.4');
    res.send(renderPrometheusMetrics());
  });

  // OpenAPI JSON/YAML & Swagger UI (Assessment 13)
  app.get('/api/openapi.json', (_req, res) => {
    const specPath = resolveOpenApiPath();
    if (!specPath) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'OpenAPI spec missing.' } });
      return;
    }
    const parsed = yaml.parse(fs.readFileSync(specPath, 'utf8'));
    res.json(parsed);
  });

  app.get('/api/docs', (_req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>AgentSphere API Documentation</title>
  <link rel="stylesheet" href="https://unpkg.com/swagger-ui-dist@5/swagger-ui.css" />
</head>
<body>
  <div id="swagger-ui"></div>
  <script src="https://unpkg.com/swagger-ui-dist@5/swagger-ui-bundle.js"></script>
  <script>
    SwaggerUIBundle({ url: '/api/openapi.json', dom_id: '#swagger-ui' });
  </script>
</body>
</html>`);
  });

  // Versioned Business APIs (/api/v1/...)
  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1/tenants', tenantsRouter);
  app.use('/api/v1/agents', agentsRouter);
  app.use('/api/v1/prompts', promptsRouter);
  app.use('/api/v1/tools', toolsRouter);
  app.use('/api/v1/knowledge', knowledgeRouter);
  app.use('/api/v1/executions', executionsRouter);
  app.use('/api/v1/approvals', approvalsRouter);
  app.use('/api/v1/usage', usageRouter);
  app.use('/api/v1/providers', providersRouter);
  app.use('/api/v1/audit-logs', auditRouter);

  app.use((req, res) => {
    res.status(404).json({
      error: {
        code: 'ROUTE_NOT_FOUND',
        message: `Endpoint ${req.method} ${req.originalUrl} not found.`,
        requestId: (req as express.Request & { requestId?: string }).requestId ?? 'unknown',
      },
    });
  });

  app.use(errorHandler);
  return app;
}
