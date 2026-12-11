import { describe, expect, it } from "vitest";

import { formatKickoff as archiveKickoff } from "@/lib/games/format";
import { formatKickoff, formatKickoffShort, melbourneZoneLabel } from "@/lib/time/melbourneTime";

describe("Melbourne kickoff times", () => {
  it("label daylight saving ending in April (first Sunday, 3 am AEDT -> 2 am AEST)", () => {
    // 2027: Sunday 4 April.
    expect(formatKickoff("2027-04-03T19:30:00+11:00")).toBe("Sat 3 Apr, 7:30 pm AEDT");
    expect(formatKickoff("2027-04-04T15:20:00+10:00")).toBe("Sun 4 Apr, 3:20 pm AEST");
    expect(melbourneZoneLabel("2027-04-03T15:59:00Z")).toBe("AEDT"); // 2:59 am AEDT on the 4th
    expect(melbourneZoneLabel("2027-04-03T16:00:00Z")).toBe("AEST"); // 2:00 am AEST
    // 2026: Sunday 5 April.
    expect(formatKickoff("2026-04-04T19:35:00+11:00")).toBe("Sat 4 Apr, 7:35 pm AEDT");
    expect(formatKickoff("2026-04-05T19:20:00+10:00")).toBe("Sun 5 Apr, 7:20 pm AEST");
  });

  it("label daylight saving starting in October (first Sunday, 2 am AEST -> 3 am AEDT)", () => {
    // 2027: Sunday 3 October.
    expect(formatKickoff("2027-10-02T14:30:00+10:00")).toBe("Sat 2 Oct, 2:30 pm AEST");
    expect(formatKickoff("2027-10-03T14:30:00+11:00")).toBe("Sun 3 Oct, 2:30 pm AEDT");
    expect(melbourneZoneLabel("2027-10-02T15:59:00Z")).toBe("AEST"); // 1:59 am AEST on the 3rd
    expect(melbourneZoneLabel("2027-10-02T16:00:00Z")).toBe("AEDT"); // 3:00 am AEDT
    // 2026: Sunday 4 October.
    expect(melbourneZoneLabel("2026-10-03T12:00:00+10:00")).toBe("AEST");
    expect(melbourneZoneLabel("2026-10-04T12:00:00+11:00")).toBe("AEDT");
  });

  it("show Melbourne time whatever the offset the time was written in", () => {
    // 7:40 pm in Perth is 9:40 pm in Melbourne (AEST).
    expect(formatKickoff("2027-05-20T19:40:00+08:00")).toBe("Thu 20 May, 9:40 pm AEST");
    expect(formatKickoff("2027-05-20T11:40:00Z")).toBe("Thu 20 May, 9:40 pm AEST");
  });

  it("are the same helper for Live and the results archive", () => {
    expect(archiveKickoff).toBe(formatKickoff);
    expect(formatKickoffShort("2027-03-11T19:30:00+11:00")).toBe("THU 7:30 PM AEDT");
    expect(formatKickoffShort("2027-07-02T12:10:00+10:00")).toBe("FRI 12:10 PM AEST");
  });
});
