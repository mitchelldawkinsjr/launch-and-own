// WS12 shared record vocabulary.
//
// The inventory, the action paths and the screens share these constants so a
// record built by one module is accepted by the others. They are plain data:
// no route is bound and no request handler is registered here.

import { deepFreeze } from '../../src/ws2-provisioning/index.mjs';
import { fail } from './errors.mjs';

export const INVENTORY_VERSION = 1;
export const INVENTORY_KIND = 'launch-and-own-installed-service-inventory';
export const RECORD_VERSION = 1;
export const RECORD_KIND = 'launch-and-own-installed-service';
export const PATH_VERSION = 1;
export const PATH_KIND = 'launch-and-own-service-action-path';

export const STATUS_LABELS = Object.freeze({
  live_verified: 'Installed · live verified',
  connected: 'Connected · not yet live verified',
  provisioned: 'Provisioned · not yet live verified',
  in_flight: 'Activation in progress',
  failed: 'Stopped — needs your decision',
  removed: 'Removed',
  not_installed: 'Not installed'
});

export const STATUS_ORDER = Object.freeze({
  failed: 0,
  in_flight: 1,
  connected: 2,
  provisioned: 3,
  live_verified: 4,
  removed: 5,
  not_installed: 6
});

export const DEFAULT_PATHS = Object.freeze({
  inventory: '/services/inventory',
  service: serviceId => '/services/inventory/' + encodeURIComponent(serviceId),
  job: jobId => '/services/job?job=' + encodeURIComponent(jobId),
  update: '/services/update',
  uninstall: '/services/uninstall',
  revoke: '/services/revoke-access',
  board: '/services'
});

export function mergePaths(paths) {
  if (paths === undefined || paths === null) return DEFAULT_PATHS;
  if (typeof paths !== 'object' || Array.isArray(paths)) {
    fail('invalid_inventory_paths', 'The wiring paths must be an object');
  }
  const merged = { ...DEFAULT_PATHS, ...paths };
  for (const key of ['inventory', 'update', 'uninstall', 'revoke', 'board']) {
    if (typeof merged[key] !== 'string' || !merged[key].startsWith('/')) {
      fail('invalid_inventory_paths', 'The ' + key + ' path must be an absolute path');
    }
  }
  for (const key of ['service', 'job']) {
    if (typeof merged[key] !== 'function') {
      fail('invalid_inventory_paths', 'The ' + key + ' path must be a function');
    }
  }
  return deepFreeze(merged);
}

export function assertRecord(record) {
  if (!record || typeof record !== 'object' || Array.isArray(record)) {
    fail('invalid_service_record', 'An installed-service record is required');
  }
  if (record.v !== RECORD_VERSION || record.kind !== RECORD_KIND) {
    fail('invalid_service_record', 'The record was not produced by the operational inventory');
  }
  if (typeof record.service !== 'string' || !record.service) {
    fail('invalid_service_record', 'The record does not name its service');
  }
  if (typeof record.siteId !== 'string' || !record.siteId) {
    fail('invalid_service_record', 'The record does not name its site');
  }
  if (!record.evidence || typeof record.evidence !== 'object') {
    fail('invalid_service_record', 'The record carries no evidence');
  }
  return record;
}
