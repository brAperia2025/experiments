// ReleaseCache — a deep module with a small interface (get / put) over a TTL policy.
// Callers never see the clock or the expiry arithmetic; they get a value or undefined.
export class ReleaseCache {
  #ttlMs;
  #clock;
  #store = new Map();
  constructor({ ttlMs = 60_000, clock = () => Date.now() } = {}) {
    this.#ttlMs = ttlMs;
    this.#clock = clock;
  }
  put(key, value) {
    this.#store.set(key, { value, at: this.#clock() });
  }
  get(key) {
    const e = this.#store.get(key);
    if (!e) return undefined;
    if (this.#clock() - e.at >= this.#ttlMs) {
      this.#store.delete(key);
      return undefined;
    }
    return e.value;
  }
}
