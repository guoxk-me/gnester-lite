import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import type { HttpConfiguration } from '../config/configuration.js';
import { configureDatabase } from './database.config.js';

@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      // AI modified: use the entry's validated snapshot and fail startup after one attempt.
      useFactory: (configuration: ConfigService<HttpConfiguration, true>) => ({
        ...configureDatabase(configuration.get('database', { infer: true })),
        retryAttempts: 1,
      }),
    }),
  ],
  exports: [TypeOrmModule],
})
export class DatabaseModule {}
