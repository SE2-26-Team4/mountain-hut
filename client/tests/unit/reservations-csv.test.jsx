import { Blob } from "node:buffer";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { exportReservationsCsv } from "../../src/utils/reservations-csv.js";

const createObjectURL = vi.fn();
const revokeObjectURL = vi.fn();
const downloadUrl = "blob:reservations-test";

beforeEach(() => {
  vi.useFakeTimers();
  createObjectURL.mockReset().mockReturnValue(downloadUrl);
  revokeObjectURL.mockReset();

  class DownloadURL extends URL {
    static createObjectURL = createObjectURL;
    static revokeObjectURL = revokeObjectURL;
  }

  vi.stubGlobal("URL", DownloadURL);
  vi.stubGlobal("Blob", Blob);
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("exports formatted rows, escapes quotes and protects spreadsheet cells", async () => {
  const downloads = [];
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function () {
    downloads.push({ filename: this.download, url: this.href });
  });

  exportReservationsCsv([
    {
      id: 27,
      hikerName: 'Rossi, "Anna"',
      bookingDate: "2026-12-25",
      slotName: "Lunch",
      slotStartTime: "12:00",
      slotEndTime: "13:00",
      partySize: 2,
      status: "confirmed",
      hikerEmail: null,
      hikerPhone: "+39 333 123 4567",
    },
    {
      id: 28,
      hikerName: " =1+1",
      bookingDate: "2026-12-25",
      slotName: "Dinner",
      partySize: 1,
      status: "cancelled",
      hikerEmail: "hiker@example.com",
    },
  ], "2026-12-25");

  expect(downloads).toEqual([{ filename: "reservations-2026-12-25.csv", url: downloadUrl }]);
  expect(createObjectURL).toHaveBeenCalledTimes(1);

  const [[blob]] = createObjectURL.mock.calls;
  expect(blob.type).toBe("text/csv;charset=utf-8");
  const bytes = new Uint8Array(await blob.arrayBuffer());
  expect(Array.from(bytes.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
  expect(await blob.text()).toBe(
    '"Reference","Hiker","Date","Meal service","Guests","Status","Email","Phone"\r\n'
    + '"#27","Rossi, ""Anna""","2026-12-25","Lunch, 12:00 - 13:00","2","confirmed","","\'+39 333 123 4567"\r\n'
    + '"#28","\' =1+1","2026-12-25","Dinner","1","cancelled","hiker@example.com",""',
  );

  expect(revokeObjectURL).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1000);
  expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith(downloadUrl);
});

it("exports the header when no reservations match", async () => {
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

  exportReservationsCsv([], "2026-12-25");

  const [[blob]] = createObjectURL.mock.calls;
  const bytes = new Uint8Array(await blob.arrayBuffer());
  expect(Array.from(bytes.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
  expect(await blob.text()).toBe(
    '"Reference","Hiker","Date","Meal service","Guests","Status","Email","Phone"',
  );
});
