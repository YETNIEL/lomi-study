export default {
  resolve: {
    // The pnpm store holds several vitest 5.1.2 copies (different peer
    // variants: otel, vite/esbuild, ...). Without this, a test file's
    // `import "vitest"` can resolve to a different copy than the CLI's,
    // so its describe/it bind to a runner instance whose `runner` was
    // never set -> "Cannot read properties of undefined (reading
    // 'config')" at the first describe. Dedupe forces one instance.
    dedupe: ["vitest"],
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    testTimeout: 120_000,
    hookTimeout: 120_000,
    sequence: { concurrent: false },
    // All test files share ONE dev database, and several suites use
    // unfiltered deleteMany() cleanups (certificates, counters, sessions).
    // Running files in parallel workers races those cleanups against
    // in-flight tests in other files (verify 404s, numbering collisions,
    // leaderboard recompute hitting deleted users), so files run
    // sequentially. Slower, deterministic. (Vitest 5 option; the old
    // singleFork knob no longer exists — verified against the installed
    // vitest dist.)
    fileParallelism: false,
  },
};
