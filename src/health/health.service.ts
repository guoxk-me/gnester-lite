import {
  Inject,
  Injectable,
  type BeforeApplicationShutdown,
} from '@nestjs/common';
import { DataSource } from 'typeorm';

interface ProbeClient {
  query(query: { text: string; query_timeout: number }): Promise<unknown>;
  end(): Promise<void>;
}

@Injectable()
export class HealthService implements BeforeApplicationShutdown {
  private isClosing = false;
  private pendingCheck: Promise<boolean> | undefined;
  constructor(@Inject(DataSource) private readonly database: DataSource) {}

  beforeApplicationShutdown(): void {
    this.isClosing = true;
  }

  async isReady(): Promise<boolean> {
    if (this.isClosing || !this.database.isInitialized) return false;
    // AI modified: share an outstanding probe so timeouts cannot accumulate new database work.
    this.pendingCheck ??= this.checkDatabase().finally(() => {
      this.pendingCheck = undefined;
    });
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const healthy = await Promise.race([
        this.pendingCheck,
        new Promise<false>((resolve) => {
          timer = setTimeout(() => resolve(false), 1000);
        }),
      ]);
      return healthy && !this.isClosing;
    } finally {
      clearTimeout(timer);
    }
  }

  private async checkDatabase(): Promise<boolean> {
    const runner = this.database.createQueryRunner();
    let client: ProbeClient | undefined;
    try {
      client = (await runner.connect()) as ProbeClient;
      await client.query({ text: 'SELECT 1', query_timeout: 800 });
      return true;
    } catch {
      // AI modified: a read timeout does not cancel SQL; close the client before pool release.
      await client?.end().catch(() => undefined);
      return false;
    } finally {
      await runner.release().catch(() => undefined);
    }
  }
}
