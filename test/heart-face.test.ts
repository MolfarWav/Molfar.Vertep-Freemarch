// The face follows the bond: code picks one of the four painted looks.
import { describe, expect, test } from "bun:test";
import { moodOf } from "../src/lib/portrait";

describe("the face of the heart", () => {
  test("a flirt warms the drawn and puts a stranger on guard", () => {
    expect(moodOf({ tier: 0, tone: "flirt" })).toBe("wary");
    expect(moodOf({ tier: 0, tone: "flirt", drawn: true })).toBe("warm");
    expect(moodOf({ tier: 2, tone: "flirt" })).toBe("warm");
  });
  test("one drawn to the hero looks warm unless angered or at work on a trouble", () => {
    expect(moodOf({ tier: 1, drawn: true })).toBe("warm");
    expect(moodOf({ tier: 1, tone: "rude", drawn: true })).toBe("wary");
    expect(moodOf({ tier: 1, tone: "threat", drawn: true })).toBe("angry");
    expect(moodOf({ tier: 1, trouble: true, topic: "work", drawn: true })).toBe("troubled");
    expect(moodOf({ tier: -3, drawn: true })).toBe("angry");
  });
});
