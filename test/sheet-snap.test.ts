// The phone sheet's drag comes to rest at the right stop.
import { describe, expect, test } from "bun:test";
import { snapSheet } from "../src/lib/sheet-snap";

const place = { peek: 116, half: 400, full: 690 };

describe("snapSheet", () => {
  test("a slow release goes to the nearest stop", () => {
    expect(snapSheet({ stops: place, height: 150, velocity: 0, closeBelow: 70 })).toBe("peek");
    expect(snapSheet({ stops: place, height: 330, velocity: 0.1, closeBelow: 70 })).toBe("half");
    expect(snapSheet({ stops: place, height: 600, velocity: -0.2, closeBelow: 70 })).toBe("full");
  });
  test("a flick goes one stop in its direction", () => {
    expect(snapSheet({ stops: place, height: 140, velocity: 1, closeBelow: 70 })).toBe("half");
    expect(snapSheet({ stops: place, height: 420, velocity: 1, closeBelow: 70 })).toBe("full");
    expect(snapSheet({ stops: place, height: 650, velocity: -1, closeBelow: 70 })).toBe("half");
    expect(snapSheet({ stops: place, height: 700, velocity: 2, closeBelow: 70 })).toBe("full");
  });
  test("closing: below the line or a flick down past the lowest stop", () => {
    expect(snapSheet({ stops: place, height: 60, velocity: 0, closeBelow: 70 })).toBe("close");
    expect(snapSheet({ stops: place, height: 100, velocity: -1, closeBelow: 70 })).toBe("close");
    expect(snapSheet({ stops: place, height: 60, velocity: 0, closeBelow: null })).toBe("peek");
    expect(snapSheet({ stops: place, height: 100, velocity: -1, closeBelow: null })).toBe("peek");
  });
  test("a sheet with one stop (a section) stays or closes", () => {
    const full = { full: 690 };
    expect(snapSheet({ stops: full, height: 600, velocity: 0, closeBelow: 480 })).toBe("full");
    expect(snapSheet({ stops: full, height: 400, velocity: 0, closeBelow: 480 })).toBe("close");
    expect(snapSheet({ stops: full, height: 650, velocity: -0.8, closeBelow: 480 })).toBe("close");
  });
  test("bad heights are ignored", () => {
    expect(snapSheet({ stops: { peek: NaN, half: 400 }, height: 10, velocity: 0, closeBelow: null })).toBe("half");
    expect(snapSheet({ stops: {}, height: 10, velocity: 0, closeBelow: 5 })).toBe("close");
  });
});
