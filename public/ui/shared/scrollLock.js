const bodies = new WeakMap();
const leases = new WeakMap();

function requireDocument(document) {
  if (document?.nodeType !== 9) {
    throw new TypeError("A browser document is required for a scroll lock");
  }
}

export function acquireLease(document) {
  requireDocument(document);
  const body = document.body;
  if (!body || body.ownerDocument !== document || !document.defaultView) {
    throw new TypeError("A document body is required for a scroll lock");
  }
  let record = bodies.get(body);
  if (!record) {
    record = { body, count: 0, original: new Map(), applied: new Map() };
    const own = (property, value) => {
      const original = {
        value: body.style.getPropertyValue(property),
        priority: body.style.getPropertyPriority(property),
      };
      record.original.set(property, original);
      body.style.setProperty(property, value, original.priority);
      record.applied.set(property, {
        value: body.style.getPropertyValue(property),
        priority: body.style.getPropertyPriority(property),
      });
    };
    const width = document.defaultView.innerWidth - document.documentElement.clientWidth;
    if (width > 0) {
      const padding = Number.parseFloat(document.defaultView.getComputedStyle(body).paddingRight) || 0;
      own("padding-right", `${padding + width}px`);
    }
    own("overflow", "hidden");
    bodies.set(body, record);
  }
  record.count += 1;
  const token = Object.freeze({});
  leases.set(token, record);
  return token;
}

export function releaseLease(token) {
  if (!leases.has(token)) throw new TypeError("Unknown scroll-lock lease");
  const record = leases.get(token);
  if (!record) return false;
  leases.set(token, null);
  record.count -= 1;
  if (record.count > 0) return true;
  bodies.delete(record.body);
  for (const [property, applied] of record.applied) {
    if (record.body.style.getPropertyValue(property) !== applied.value ||
        record.body.style.getPropertyPriority(property) !== applied.priority) continue;
    const original = record.original.get(property);
    if (original.value) record.body.style.setProperty(property, original.value, original.priority);
    else record.body.style.removeProperty(property);
  }
  return true;
}

export const scrollLock = Object.freeze({ acquireLease, releaseLease });
