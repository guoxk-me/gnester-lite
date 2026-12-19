import { Module } from '@nestjs/common';
import { getConfigToken } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import type { DatabaseConfiguration } from '../config/configuration.js';
import { configureDatabase } from './database.config.js';

@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      inject: [getConfigToken('database')],
      // AI modified: use the entry's validated snapshot and fail startup after one attempt.
      useFactory: (database: DatabaseConfiguration) => ({
        ...configureDatabase(database),
        retryAttempts: 1,
      }),
    }),
  ],
  exports: [TypeOrmModule],
})
export class DatabaseModule {}
