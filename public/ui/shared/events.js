/**
 * The only sanctioned way for a component to emit.
 *
 * Components never construct events directly: a single helper keeps every
 * emitted event bubbling and composed, so a consumer can listen on the mount
 * host, and keeps the emitted name a literal that the contract extractor can
 * read out of source.
 */
export function emit(target, name, detail) {
  return target.dispatchEvent(
    new CustomEvent(name, {
      bubbles: true,
      composed: true,
      detail,
    }),
  );
}
