// Dependency graph and deterministic execution order.
//
// Resource dependencies are declared by the catalogue, not by a manifest, so a
// caller cannot claim that a form Worker comes before its database. The order is
// stable: a lexicographic tie-break means two runs with the same manifest produce
// the same plan. Uninstall uses the reverse order in updates.mjs.

import { deepFreeze, digestOf } from './canonical.mjs';
import { fail } from './errors.mjs';
import { validateManifest } from './manifest.mjs';
import { getService, SERVICES, SERVICE_IDS } from './services.mjs';
import { resourceIdentity } from './identity.mjs';

export const GRAPH_VERSION = 1;

export function buildResourceGraph(manifest) {
  const normalized = validateManifest(manifest);
  const service = getService(normalized.service);
  const present = new Set(normalized.resources.map(entry => entry.key));
  const nodes = [...present].sort();
  const edges = [];
  for (const key of nodes) {
    const descriptor = service.resources.find(resource => resource.key === key);
    for (const dependency of descriptor.dependsOn) {
      if (!present.has(dependency)) {
        fail('dependency_missing', 'Resource ' + key + ' depends on absent resource ' + dependency);
      }
      edges.push(Object.freeze({ from: dependency, to: key }));
    }
  }
  edges.sort((a, b) => (a.from + '\u0000' + a.to).localeCompare(b.from + '\u0000' + b.to));

  const indegree = new Map(nodes.map(key => [key, 0]));
  const outgoing = new Map(nodes.map(key => [key, []]));
  for (const edge of edges) {
    indegree.set(edge.to, indegree.get(edge.to) + 1);
    outgoing.get(edge.from).push(edge.to);
  }
  for (const list of outgoing.values()) list.sort();

  const ready = nodes.filter(key => indegree.get(key) === 0).sort();
  const order = [];
  const layers = [];
  while (ready.length) {
    const layer = [...ready].sort();
    layers.push(Object.freeze(layer));
    ready.length = 0;
    for (const key of layer) {
      order.push(key);
      for (const target of outgoing.get(key)) {
        indegree.set(target, indegree.get(target) - 1);
        if (indegree.get(target) === 0) ready.push(target);
      }
    }
  }
  if (order.length !== nodes.length) {
    const remaining = nodes.filter(key => !order.includes(key));
    fail('dependency_cycle', 'Resource dependencies contain a cycle', { remaining });
  }

  const depth = new Map();
  for (const key of order) {
    const descriptor = service.resources.find(resource => resource.key === key);
    depth.set(key, descriptor.dependsOn.length
      ? 1 + Math.max(...descriptor.dependsOn.map(dep => depth.get(dep)))
      : 0);
  }

  return deepFreeze({
    v: GRAPH_VERSION,
    service: normalized.service,
    nodes,
    edges,
    order,
    layers,
    depth: Object.fromEntries([...depth.entries()].sort(([a], [b]) => a.localeCompare(b)))
  });
}

export function buildOperationPlan(manifest) {
  const normalized = validateManifest(manifest);
  const service = getService(normalized.service);
  const graph = buildResourceGraph(normalized);
  const plan = graph.order.map(key => {
    const entry = normalized.resources.find(resource => resource.key === key);
    const descriptor = service.resources.find(resource => resource.key === key);
    const operation = descriptor.operations.apply;
    if (descriptor.manual) {
      return deepFreeze({
        resourceKey: key,
        kind: 'manual',
        operation: null,
        provider: descriptor.provider,
        providerName: null,
        identityDigest: null,
        idempotencyKey: null,
        dependsOn: descriptor.dependsOn,
        manualStep: descriptor.uninstall.manualStep ?? null
      });
    }
    const identity = resourceIdentity({
      fence: normalized.fence,
      serviceId: normalized.service,
      descriptor,
      params: entry.params
    });
    return deepFreeze({
      resourceKey: key,
      kind: descriptor.kind,
      operation,
      provider: descriptor.provider,
      providerName: identity.providerName,
      identityDigest: identity.identityDigest,
      idempotencyKey: identity.idempotencyKey,
      dependsOn: descriptor.dependsOn,
      params: entry.params
    });
  });
  return deepFreeze({
    v: GRAPH_VERSION,
    service: normalized.service,
    manifestDigest: digestOf(normalized),
    resources: plan,
    order: graph.order
  });
}

export function buildServiceGraph() {
  const edges = [];
  for (const entry of SERVICES) {
    for (const dependency of entry.dependsOn) {
      if (!SERVICE_IDS.includes(dependency)) {
        fail('unknown_service_dependency', 'Service ' + entry.id + ' depends on unknown ' + dependency);
      }
      edges.push(Object.freeze({ from: dependency, to: entry.id }));
    }
  }
  const indegree = new Map(SERVICE_IDS.map(id => [id, 0]));
  const outgoing = new Map(SERVICE_IDS.map(id => [id, []]));
  for (const edge of edges) {
    indegree.set(edge.to, indegree.get(edge.to) + 1);
    outgoing.get(edge.from).push(edge.to);
  }
  for (const list of outgoing.values()) list.sort();
  const ready = SERVICE_IDS.filter(id => indegree.get(id) === 0).sort();
  const order = [];
  while (ready.length) {
    const id = ready.shift();
    order.push(id);
    for (const target of outgoing.get(id)) {
      indegree.set(target, indegree.get(target) - 1);
      if (indegree.get(target) === 0) {
        ready.push(target);
        ready.sort();
      }
    }
  }
  if (order.length !== SERVICE_IDS.length) {
    fail('service_dependency_cycle', 'Service dependencies contain a cycle',
      { remaining: SERVICE_IDS.filter(id => !order.includes(id)) });
  }
  return deepFreeze({ v: GRAPH_VERSION, nodes: SERVICE_IDS, edges, order });
}

export function transitiveDependencies(serviceId) {
  const service = getService(serviceId);
  const collected = new Set();
  const visit = id => {
    for (const dependency of getService(id).dependsOn) {
      if (collected.has(dependency)) continue;
      collected.add(dependency);
      visit(dependency);
    }
  };
  visit(service.id);
  return Object.freeze([...collected].sort());
}

export function assertServiceDependenciesReady(serviceId, readyServices) {
  const missing = transitiveDependencies(serviceId).filter(id => !readyServices.includes(id));
  if (missing.length) {
    fail('service_dependency_not_ready',
      'Service ' + serviceId + ' needs prior service(s): ' + missing.join(', '), { missing });
  }
  return true;
}

export function reverseOrder(order) {
  return Object.freeze([...order].reverse());
}
