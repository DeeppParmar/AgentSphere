import pino from 'pino';

export const logger = pino({
  level: process.env.LOG_LEVEL ?? 'info',
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'req.headers["x-api-key"]',
      '*.password',
      '*.secret',
      '*.apiKey',
      '*.encrypted_key',
    ],
    censor: '[REDACTED]',
  },
});

// Simple in-process metrics registry for /api/metrics (Prometheus text + JSON summary)
export const metrics = {
  httpRequestsTotal: 0,
  httpErrorsTotal: 0,
  executionsStartedTotal: 0,
  executionsCompletedTotal: 0,
  executionsFailedTotal: 0,
  toolBlocksTotal: 0,
  promptInjectionsBlockedTotal: 0,
  quotaBlocksTotal: 0,
  tokensConsumedTotal: 0,
};

export function renderPrometheusMetrics(): string {
  return [
    '# HELP agentsphere_http_requests_total Total HTTP requests handled',
    '# TYPE agentsphere_http_requests_total counter',
    `agentsphere_http_requests_total ${metrics.httpRequestsTotal}`,
    '# HELP agentsphere_http_errors_total Total HTTP 5xx/4xx errors',
    '# TYPE agentsphere_http_errors_total counter',
    `agentsphere_http_errors_total ${metrics.httpErrorsTotal}`,
    '# HELP agentsphere_executions_started_total Agent executions started',
    '# TYPE agentsphere_executions_started_total counter',
    `agentsphere_executions_started_total ${metrics.executionsStartedTotal}`,
    '# HELP agentsphere_executions_completed_total Agent executions completed',
    '# TYPE agentsphere_executions_completed_total counter',
    `agentsphere_executions_completed_total ${metrics.executionsCompletedTotal}`,
    '# HELP agentsphere_tool_blocks_total Unauthorized or unsafe tool calls blocked',
    '# TYPE agentsphere_tool_blocks_total counter',
    `agentsphere_tool_blocks_total ${metrics.toolBlocksTotal}`,
    '# HELP agentsphere_prompt_injections_blocked_total Prompt injection attempts blocked',
    '# TYPE agentsphere_prompt_injections_blocked_total counter',
    `agentsphere_prompt_injections_blocked_total ${metrics.promptInjectionsBlockedTotal}`,
    '# HELP agentsphere_quota_blocks_total Runs blocked by tenant usage limits',
    '# TYPE agentsphere_quota_blocks_total counter',
    `agentsphere_quota_blocks_total ${metrics.quotaBlocksTotal}`,
    '# HELP agentsphere_tokens_consumed_total Total model tokens consumed',
    '# TYPE agentsphere_tokens_consumed_total counter',
    `agentsphere_tokens_consumed_total ${metrics.tokensConsumedTotal}`,
    '',
  ].join('\n');
}
