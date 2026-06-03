import { describe, expect, it } from "vitest";
import { hashPlan, hashText } from "../src/hash.js";
import { parseNextStepsResponse } from "../src/parse.js";

describe("parseNextStepsResponse", () => {
  it("parses strict JSON", () => {
    const parsed = parseNextStepsResponse(
      JSON.stringify({
        status: "continue",
        summary: "next",
        next_steps: [{ id: "step-1", description: "Edit file", reason: "Fix bug", risk: "low" }],
        blocking_reason: null,
        human_question: null,
        transition_signal: null
      })
    );

    expect(parsed.ok).toBe(true);
    expect(parsed.data?.status).toBe("continue");
    expect(parsed.data?.next_steps).toHaveLength(1);
  });

  it("extracts JSON from markdown", () => {
    const parsed = parseNextStepsResponse(`Voici la réponse:

\`\`\`json
{
  "status": "done",
  "summary": "terminé",
  "next_steps": [],
  "blocking_reason": null,
  "human_question": null,
  "transition_signal": null
}
\`\`\`
`);

    expect(parsed.ok).toBe(true);
    expect(parsed.data?.status).toBe("done");
  });

  it("returns an error for invalid JSON", () => {
    const parsed = parseNextStepsResponse("pas du json");
    expect(parsed.ok).toBe(false);
  });
});

describe("hash helpers", () => {
  it("normalizes text before hashing", () => {
    expect(hashText("Hello   World")).toBe(hashText("hello world"));
  });

  it("normalizes equivalent plans before hashing", () => {
    const base = {
      status: "continue" as const,
      summary: "x",
      next_steps: [{ id: "a", description: "Run Test", reason: "Check", risk: "low" as const }],
      blocking_reason: null,
      human_question: null,
      transition_signal: null
    };

    const variant = {
      ...base,
      summary: "different summary",
      next_steps: [{ id: "b", description: " run   test ", reason: "check", risk: "low" as const }]
    };

    expect(hashPlan(base)).toBe(hashPlan(variant));
  });
});
