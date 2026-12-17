function dataRecord(value) {
  if (!value || typeof value !== "object") return null;
  const prototype = Object.getPrototypeOf(value);
  if (!Array.isArray(value) && prototype !== Object.prototype && prototype !== null) return null;
  const descriptors = Object.getOwnPropertyDescriptors(value);
  if (Reflect.ownKeys(descriptors).some((key) => !Object.hasOwn(descriptors[key], "value"))) return null;
  const keys = Reflect.ownKeys(descriptors).filter((key) => descriptors[key].enumerable);
  return { prototype, descriptors, keys };
}

export function observeData(value) {
  const seen = new WeakSet();
  const pending = [value];
  while (pending.length) {
    const current = pending.pop();
    const record = dataRecord(current);
    if (!record || seen.has(current)) continue;
    seen.add(current);
    // Reactive proxies subscribe through reads, not descriptor enumeration.
    for (const key of record.keys) pending.push(current[key]);
  }
  return value;
}

export function snapshotData(value) {
  const copies = new WeakMap();
  const pending = [];
  const copy = (source) => {
    const record = dataRecord(source);
    if (!record) return source;
    if (copies.has(source)) return copies.get(source);
    const target = Array.isArray(source)
      ? new Array(record.descriptors.length.value)
      : Object.create(record.prototype);
    copies.set(source, target);
    pending.push({ record, target });
    return target;
  };
  const result = copy(value);
  while (pending.length) {
    const { record, target } = pending.pop();
    for (const key of record.keys) {
      Object.defineProperty(target, key, {
        value: copy(record.descriptors[key].value),
        enumerable: true,
        configurable: true,
        writable: true,
      });
    }
  }
  return result;
}

export function sameData(left, right) {
  const forward = new WeakMap();
  const reverse = new WeakMap();
  const pending = [[left, right]];
  while (pending.length) {
    const [current, previous] = pending.pop();
    const currentRecord = dataRecord(current);
    const previousRecord = dataRecord(previous);
    if (!currentRecord || !previousRecord) {
      if (!Object.is(current, previous)) return false;
      continue;
    }
    if (currentRecord.prototype !== previousRecord.prototype ||
        Array.isArray(current) !== Array.isArray(previous)) return false;
    if (Array.isArray(current) && currentRecord.descriptors.length.value !== previousRecord.descriptors.length.value) return false;
    if (forward.has(current) || reverse.has(previous)) {
      if (forward.get(current) !== previous || reverse.get(previous) !== current) return false;
      continue;
    }
    forward.set(current, previous);
    reverse.set(previous, current);
    if (currentRecord.keys.length !== previousRecord.keys.length ||
        currentRecord.keys.some((key, index) => key !== previousRecord.keys[index])) return false;
    for (const key of currentRecord.keys) {
      pending.push([currentRecord.descriptors[key].value, previousRecord.descriptors[key].value]);
    }
  }
  return true;
}

export function snapshotProps(props) {
  const record = dataRecord(props);
  if (!record || Array.isArray(props) || record.keys.some((key) => typeof key !== "string")) {
    throw new TypeError("Host props must be an ordinary data record with string keys and no accessors");
  }
  return snapshotData(props);
}

export function prepareProps(previous, props, defaults = {}) {
  const snapshot = snapshotProps(props);
  const changes = Object.create(null);
  for (const key of new Set([...Object.keys(previous ?? {}), ...Object.keys(snapshot)])) {
    if (!Object.hasOwn(snapshot, key)) {
      const fallback = Object.getOwnPropertyDescriptor(defaults, key);
      if (fallback && !Object.hasOwn(fallback, "value")) {
        throw new TypeError(`Cannot reset accessor-backed default prop ${key}`);
      }
      Object.defineProperty(changes, key, {
        value: snapshotData(fallback?.value), enumerable: true, configurable: true, writable: true,
      });
    } else if (!previous || !Object.hasOwn(previous, key) || !sameData(snapshot[key], previous[key])) {
      Object.defineProperty(changes, key, {
        value: snapshot[key], enumerable: true, configurable: true, writable: true,
      });
    }
  }
  return { snapshot, changes };
}
