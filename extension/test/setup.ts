// jsdom lacks Web Locks. Node 24.5+ provides the native LockManager interface,
// shared across independently imported modules, just like same-origin browsers.
import { locks } from 'node:worker_threads';

Object.defineProperty(navigator, 'locks', { value: locks, configurable: true });
