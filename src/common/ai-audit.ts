import { AsyncLocalStorage } from 'node:async_hooks';
import type { RequestHandler } from 'express';
import { isUuid } from './request-parsers.js';

// AI modified: this optional correlation label never grants permission to call a business API.
export const aiAudit = new AsyncLocalStorage<string>();
export const trackAiRun: RequestHandler = (request, _response, next) => {
  const runId = request.get('X-AI-Run-Id');
  if (runId && isUuid(runId)) aiAudit.run(runId, next);
  else next();
};
