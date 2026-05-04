import { describe, expect, it } from "vitest";
import { ConfigSchema } from "../src/types.js";
import { createRunState } from "../src/state.js";
import { elapsedMsSinceRunStart, formatDuration, stampElapsed } from "../src/time.js";

describe("time helpers", () => {
  it("formats durations for overnight readability", () => {
    expect(formatDuration(999)).toBe("0s");
    expect(formatDuration(65_000)).toBe("1m 5s");
    expect(formatDuration(3_665_000)).toBe("1h 1m 5s");
  });

  it("stamps blocked runs with elapsed time", () => {
    const config = ConfigSchema.parse({});
    const run = createRunState({ id: "run-time", target: "/tmp", config });
    run.startedAt = "2026-05-02T00:00:00.000Z";

    stampElapsed(run, "blocked", new Date("2026-05-02T01:02:03.000Z"));

    expect(run.blockedAt).toBe("2026-05-02T01:02:03.000Z");
    expect(run.elapsedMs).toBe(3_723_000);
    expect(run.elapsedHuman).toBe("1h 2m 3s");
    expect(elapsedMsSinceRunStart(run, new Date("2026-05-02T01:02:03.000Z"))).toBe(3_723_000);
  });
});
