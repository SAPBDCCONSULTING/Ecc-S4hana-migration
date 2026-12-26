import 'reflect-metadata';
import { startWorker } from './worker/start-worker';

/** Entry point of the scan worker process (`node dist/worker.js`). Scale by running more of these. */
void startWorker();
