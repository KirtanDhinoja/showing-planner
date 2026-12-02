import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { ApiError, badRequest, errorResponse, readJson } from '../../src/lib/http';
import { WeatherUnavailableError } from '../../src/lib/open-meteo';

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('errorResponse', () => {
  it('turns an ApiError into its status, code and details', async () => {
    const res = errorResponse(badRequest('Validation failed', [{ field: 'city', message: 'bad' }]));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Validation failed',
        details: [{ field: 'city', message: 'bad' }],
      },
    });
  });

  it('leaves out details when there are none', async () => {
    const body = await errorResponse(new ApiError(409, 'DUPLICATE_SHOWING', 'taken')).json();
    expect(body.error).toEqual({ code: 'DUPLICATE_SHOWING', message: 'taken' });
  });

  it('maps a weather failure to 503 with a friendly message', async () => {
    const res = errorResponse(new WeatherUnavailableError('The weather forecast is unavailable right now'));
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.error.code).toBe('WEATHER_UNAVAILABLE');
    expect(body.error.message).toBe('The weather forecast is unavailable right now');
  });

  it('hides the details of unexpected errors', async () => {
    const res = errorResponse(new Error('password=hunter2 connection refused'));
    expect(res.status).toBe(500);
    const text = JSON.stringify(await res.json());
    expect(text).toContain('Something went wrong');
    expect(text).not.toContain('hunter2');
  });
});

describe('readJson', () => {
  const post = (body: string) => new Request('http://localhost/x', { method: 'POST', body });

  it('returns a JSON object', async () => {
    expect(await readJson(post('{"a":1}'))).toEqual({ a: 1 });
  });

  it.each(['{oops', '', '[1,2]', '"text"', 'null'])('rejects %j with 400', async (body) => {
    await expect(readJson(post(body))).rejects.toMatchObject({ status: 400 });
  });
});