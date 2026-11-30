import { DataSource } from 'typeorm';
import { HealthService } from './health.service.js';

it('bounds readiness and shares a stalled check, then releases its own runner', async () => {
  vi.useFakeTimers();
  const database = new DataSource({ type: 'postgres' });
  Object.defineProperty(database, 'isInitialized', { value: true });
  let finish: (() => void) | undefined;
  const query = vi.fn(
    () =>
      new Promise<void>((accept) => {
        finish = accept;
      }),
  );
  const runner = database.createQueryRunner();
  const end = vi.fn().mockResolvedValue(undefined);
  vi.spyOn(runner, 'connect').mockResolvedValue({ query, end });
  const release = vi.spyOn(runner, 'release').mockResolvedValue();
  vi.spyOn(database, 'createQueryRunner').mockReturnValue(runner);
  const health = new HealthService(database);
  try {
    const first = health.isReady();
    const second = health.isReady();
    await vi.advanceTimersByTimeAsync(1000);
    expect(await first).toBe(false);
    expect(await second).toBe(false);
    expect(query).toHaveBeenCalledTimes(1);
    const third = health.isReady();
    finish?.();
    expect(await third).toBe(true);
    expect(release).toHaveBeenCalledTimes(1);
    expect(end).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});

it('closes a failed probe client before releasing its runner', async () => {
  const database = new DataSource({ type: 'postgres' });
  Object.defineProperty(database, 'isInitialized', { value: true });
  const runner = database.createQueryRunner();
  const actions: string[] = [];
  vi.spyOn(runner, 'connect').mockResolvedValue({
    query: async () => {
      throw new Error('Query read timeout');
    },
    end: async () => {
      actions.push('disconnect');
    },
  });
  vi.spyOn(runner, 'release').mockImplementation(async () => {
    actions.push('release');
  });
  vi.spyOn(database, 'createQueryRunner').mockReturnValue(runner);
  expect(await new HealthService(database).isReady()).toBe(false);
  expect(actions).toEqual(['disconnect', 'release']);
});
it('releases the runner when acquiring a connection fails', async () => {
  const database = new DataSource({ type: 'postgres' });
  Object.defineProperty(database, 'isInitialized', { value: true });
  const runner = database.createQueryRunner();
  vi.spyOn(runner, 'connect').mockRejectedValue(
    new Error('connection timeout'),
  );
  const release = vi.spyOn(runner, 'release').mockResolvedValue();
  vi.spyOn(database, 'createQueryRunner').mockReturnValue(runner);
  expect(await new HealthService(database).isReady()).toBe(false);
  expect(release).toHaveBeenCalledTimes(1);
});
