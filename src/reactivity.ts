export type Dispose = () => void;

type Key = string | symbol;
type Dep = Set<EffectRecord>;

const ITERATE_KEY: unique symbol = Symbol("mudara.iterate");

interface Owner {
  disposers: Set<Dispose>;
  disposed: boolean;
}

let activeEffect: EffectRecord | undefined;
let activeOwner: Owner | undefined;
let batchDepth = 0;
const pendingEffects = new Set<EffectRecord>();

export function createOwner<T>(fn: () => T): { result: T; dispose: Dispose } {
  const owner: Owner = { disposers: new Set(), disposed: false };
  let disposed = false;
  const dispose: Dispose = () => {
    if (disposed) return;
    disposed = true;
    owner.disposed = true;
    for (const disposeChild of [...owner.disposers]) disposeChild();
    owner.disposers.clear();
  };
  const previous = activeOwner;
  activeOwner = owner;
  let result: T;
  try {
    result = fn();
  } catch (error) {
    // Do not leak the effects created before the throw.
    dispose();
    throw error;
  } finally {
    activeOwner = previous;
  }
  return { result, dispose };
}

class EffectRecord {
  deps = new Set<Dep>();
  cleanups: Array<() => void> = [];
  active = true;
  running = false;

  constructor(
    private fn: () => void,
    private scheduler?: () => void,
  ) {}

  run(): void {
    if (!this.active || this.running) return;
    this.running = true;
    for (const cleanup of this.cleanups.splice(0)) cleanup();
    for (const dep of this.deps) dep.delete(this);
    this.deps.clear();
    const previous = activeEffect;
    activeEffect = this;
    try {
      this.fn();
    } finally {
      activeEffect = previous;
      this.running = false;
    }
  }

  notify(): void {
    if (!this.active) return;
    if (this.scheduler) this.scheduler();
    else schedule(this);
  }

  dispose: Dispose = () => {
    if (!this.active) return;
    this.active = false;
    for (const cleanup of this.cleanups.splice(0)) cleanup();
    for (const dep of this.deps) dep.delete(this);
    this.deps.clear();
    activeOwner?.disposers.delete(this.dispose);
  };
}

function schedule(record: EffectRecord): void {
  if (batchDepth > 0) pendingEffects.add(record);
  else record.run();
}

function flushPending(): void {
  while (pendingEffects.size > 0) {
    const records = [...pendingEffects];
    pendingEffects.clear();
    for (const record of records) record.run();
  }
}

export function effect(fn: () => void): Dispose {
  const record = new EffectRecord(fn);
  if (activeOwner && !activeOwner.disposed) activeOwner.disposers.add(record.dispose);
  record.run();
  return record.dispose;
}

/**
 * Run `fn` when the enclosing owner (a mounted root or a rendered branch) is disposed, not when
 * the current effect re-runs. Use it for state that must survive updates, like keyed list rows.
 */
export function onDispose(fn: Dispose): void {
  if (activeOwner && !activeOwner.disposed) activeOwner.disposers.add(fn);
}

export function onCleanup(fn: () => void): void {
  activeEffect?.cleanups.push(fn);
}

export function untrack<T>(fn: () => T): T {
  const previous = activeEffect;
  activeEffect = undefined;
  try {
    return fn();
  } finally {
    activeEffect = previous;
  }
}

export function batch<T>(fn: () => T): T {
  batchDepth++;
  try {
    return fn();
  } finally {
    batchDepth--;
    if (batchDepth === 0) flushPending();
  }
}

function trackDep(dep: Dep): void {
  if (!activeEffect || !activeEffect.active) return;
  dep.add(activeEffect);
  activeEffect.deps.add(dep);
}

function triggerDep(dep: Dep): void {
  for (const record of [...dep]) record.notify();
}

export interface Computed<T> {
  (): T;
  readonly value: T;
}

export function computed<T>(fn: () => T): Computed<T> {
  let value!: T;
  let dirty = true;
  const dep: Dep = new Set();
  const record = new EffectRecord(
    () => {
      value = fn();
      dirty = false;
    },
    () => {
      if (!dirty) {
        dirty = true;
        triggerDep(dep);
      }
    },
  );
  if (activeOwner && !activeOwner.disposed) activeOwner.disposers.add(record.dispose);

  const read = (): T => {
    trackDep(dep);
    if (dirty) record.run();
    return value;
  };
  const callable = (() => read()) as Computed<T>;
  Object.defineProperty(callable, "value", {
    enumerable: true,
    get: read,
  });
  return callable;
}

const targetDeps = new WeakMap<object, Map<Key, Dep>>();
const rawToProxy = new WeakMap<object, object>();
const proxyToRaw = new WeakMap<object, object>();

function track(target: object, key: Key): void {
  if (!activeEffect) return;
  let depsMap = targetDeps.get(target);
  if (!depsMap) {
    depsMap = new Map();
    targetDeps.set(target, depsMap);
  }
  let dep = depsMap.get(key);
  if (!dep) {
    dep = new Set();
    depsMap.set(key, dep);
  }
  trackDep(dep);
}

function trigger(target: object, key: Key): void {
  const dep = targetDeps.get(target)?.get(key);
  if (dep) triggerDep(dep);
}

function isReactiveable(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) return false;
  if (Array.isArray(value)) return true;
  const proto = Object.getPrototypeOf(value) as unknown;
  return proto === Object.prototype || proto === null;
}

function isArrayIndex(key: Key): boolean {
  if (typeof key !== "string") return false;
  const number = Number(key);
  return Number.isInteger(number) && number >= 0 && number < 4294967295 && String(number) === key;
}

const ARRAY_MUTATORS = new Set([
  "push",
  "pop",
  "shift",
  "unshift",
  "splice",
  "sort",
  "reverse",
  "fill",
  "copyWithin",
]);

const reactiveHandlers: ProxyHandler<object> = {
  get(target, key, receiver) {
    const value = Reflect.get(target, key, receiver) as unknown;
    track(target, key);
    if (
      Array.isArray(target) &&
      typeof key === "string" &&
      ARRAY_MUTATORS.has(key) &&
      typeof value === "function"
    ) {
      const method = value as (...args: unknown[]) => unknown;
      return (...args: unknown[]) =>
        batch(() => Reflect.apply(method, receiver, args) as unknown);
    }
    return isReactiveable(value) ? reactive(value) : value;
  },
  set(target, key, value, receiver) {
    const hadProperty = Array.isArray(target)
      ? isArrayIndex(key)
        ? Number(key) < (target as unknown[]).length
        : key === "length"
      : Object.prototype.hasOwnProperty.call(target, key);
    const oldValue = Reflect.get(target, key, target) as unknown;
    const result = Reflect.set(target, key, value, receiver);
    if (target !== toRaw(receiver)) return result;
    batch(() => {
      if (Array.isArray(target) && key === "length") {
        trigger(target, "length");
        trigger(target, ITERATE_KEY);
      } else if (!hadProperty) {
        trigger(target, key);
        trigger(target, ITERATE_KEY);
        if (Array.isArray(target) && isArrayIndex(key)) trigger(target, "length");
      } else if (!Object.is(oldValue, value)) {
        trigger(target, key);
      }
    });
    return result;
  },
  deleteProperty(target, key) {
    const hadProperty = Object.prototype.hasOwnProperty.call(target, key);
    const result = Reflect.deleteProperty(target, key);
    if (hadProperty && result) {
      batch(() => {
        trigger(target, key);
        trigger(target, ITERATE_KEY);
      });
    }
    return result;
  },
  has(target, key) {
    track(target, key);
    return Reflect.has(target, key);
  },
  ownKeys(target) {
    track(target, ITERATE_KEY);
    if (Array.isArray(target)) track(target, "length");
    return Reflect.ownKeys(target);
  },
};

export function reactive<T extends object>(target: T): T {
  if (proxyToRaw.has(target)) return target;
  if (!isReactiveable(target)) return target;
  const cached = rawToProxy.get(target);
  if (cached) return cached as T;
  const proxy = new Proxy(target, reactiveHandlers);
  rawToProxy.set(target, proxy);
  proxyToRaw.set(proxy, target);
  return proxy as T;
}

/** Alias that reads naturally in generated code: `const ui = state({ count: 0 })`. */
export function state<T extends object>(target: T): T {
  return reactive(target);
}

export function toRaw<T extends object>(value: T): T {
  return (proxyToRaw.get(value) as T | undefined) ?? value;
}

export function isReactive(value: unknown): boolean {
  return typeof value === "object" && value !== null && proxyToRaw.has(value);
}
