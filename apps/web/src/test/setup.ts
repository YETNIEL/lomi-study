import "@testing-library/jest-dom/vitest";

// jsdom does not implement ResizeObserver; the certificate preview frame
// guards for its absence, and this stub keeps tests exercising it.
class ResizeObserverStub {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = ResizeObserverStub;
}
