import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { readConfiguration } from '../config/configuration.js';
import { configureDatabase } from './database.config.js';

// AI modified: only the standalone CLI entry reads its own configuration snapshot.
const configuration = readConfiguration({ entry: 'database' });
export default new DataSource(configureDatabase(configuration.database));
