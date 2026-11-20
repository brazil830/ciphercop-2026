import { describe, expect, it, vi } from "vitest";
import { downloadTextFile, toCsv } from "./exportUtils";

describe("exportUtils", () => {
  it("formats RFC-4180 CSV with escaped quotes, commas, newlines, null values, and formula-injection protection", () => {
    const csv = toCsv(
      ["ID", "Summary, Notes", "Status", "Formula"],
      [
        ["inc-1", 'Crowd near "Gate 2"', "completed", "=cmd|' /C calc'!A0"],
        ["inc-2", "Line 1\nLine 2", null, -12.5],
      ],
    );
    const lines = csv.split("\n");
    expect(lines[0]).toBe('ID,"Summary, Notes",Status,Formula');
    expect(lines[1]).toBe('inc-1,"Crowd near ""Gate 2""",completed,\'=cmd|\' /C calc\'!A0');
    expect(csv).toContain('"Line 1\nLine 2",,-12.5');
  });

  it("creates and revokes an object URL when downloading a text file", () => {
    const origCreate = URL.createObjectURL;
    const origRevoke = URL.revokeObjectURL;
    const createMock = vi.fn().mockReturnValue("blob:ciphercop-test");
    const revokeMock = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { value: createMock, configurable: true, writable: true });
    Object.defineProperty(URL, "revokeObjectURL", { value: revokeMock, configurable: true, writable: true });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    try {
      downloadTextFile("report.csv", "a,b\n1,2", "text/csv");

      expect(createMock).toHaveBeenCalledTimes(1);
      expect(clickSpy).toHaveBeenCalledTimes(1);
      expect(revokeMock).toHaveBeenCalledWith("blob:ciphercop-test");
    } finally {
      Object.defineProperty(URL, "createObjectURL", { value: origCreate, configurable: true, writable: true });
      Object.defineProperty(URL, "revokeObjectURL", { value: origRevoke, configurable: true, writable: true });
      clickSpy.mockRestore();
    }
  });
});
