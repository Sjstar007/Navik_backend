import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { parseEnv } from '../src/config/env.js';

describe('AvsarPath Backend Foundation', () => {
  const app = createApp();

  it('returns 200 OK on GET /health with service metadata', async () => {
    const res = await request(app).get('/health');

    expect(res.status).toBe(200);
    expect(res.headers['x-request-id']).toBeTruthy();
    expect(res.body.data).toMatchObject({
      status: 'ok',
      service: 'AvsarPath',
      timezone: 'Asia/Kolkata',
    });
  });

  it('returns 200 OK on GET /api/v1/meta', async () => {
    const res = await request(app).get('/api/v1/meta');

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      name: 'AvsarPath',
      apiVersion: 'v1',
      timezone: 'Asia/Kolkata',
    });
  });

  it('returns baseline OpenAPI specification on GET /api/v1/openapi.json', async () => {
    const res = await request(app).get('/api/v1/openapi.json');

    expect(res.status).toBe(200);
    expect(res.body.openapi).toBe('3.1.0');
    expect(res.body.info.title).toContain('AvsarPath');
  });

  it('returns consistent 404 error envelope for unknown routes', async () => {
    const res = await request(app).get('/api/v1/non-existent');

    expect(res.status).toBe(404);
    expect(res.body.error).toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(res.body.error.requestId).toBeTruthy();
  });

  it('validates environment defaults cleanly', () => {
    const parsed = parseEnv({});
    expect(parsed.APP_NAME).toBe('AvsarPath');
    expect(parsed.APP_TIMEZONE).toBe('Asia/Kolkata');
    expect(parsed.PORT).toBe(4000);
  });
});
