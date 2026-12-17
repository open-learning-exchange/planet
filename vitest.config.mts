import { defineConfig } from 'vitest/config';

// West of UTC, where Guatemala's communities are: a date read as UTC midnight lands on the previous day here, not on UTC runners
process.env.TZ = 'America/Guatemala';

// Runner options the angular.json test target can't set; it owns the spec list and environment
export default defineConfig({
  test: {
    globals: true,
    // The Angular builder turns this off, which lets specs leak into each other
    isolate: true,
    reporters: [ 'default' ],
  },
});
