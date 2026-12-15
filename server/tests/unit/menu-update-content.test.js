import { describe, expect, it } from "vitest";

import { buildMenuUpdateEmail } from "../../services/menu-update-content.js";

const reservation = {
  id: 42,
  slotId: 7,
  bookingDate: "2026-11-05",
  slotName: " Dinner ",
  slotStartTime: "19:00",
  slotEndTime: "21:00",
  hikerName: " Ada Rossi ",
  hikerEmail: " ada@example.com ",
  partySize: 3,
};

// Formatted as the staff menu editor saves it, with escaped characters.
const content = [
  "## Today",
  "**Barley Soup** with *speck*",
  "",
  "- **Polenta** — corn (Allergens: milk)",
  "  - *Mountain cheese*",
  "- Pasta \\<al dente\\> 5\\* mac_and_cheese",
].join("\n");

describe("menu update email", () => {
  it("announces the first publication and links to the menu and reservation", () => {
    const email = buildMenuUpdateEmail({
      reservation,
      menu: { content },
      menuEvent: "published",
    });

    expect(email.subject).toContain("Menu available for booking #42");
    expect(email.html).not.toContain("cid:menu-update-warning");
    expect(email.html).toContain("The menu for your reservation is now available");
    expect(email.html).toContain("/menu?slotId=7");
    expect(email.html).toContain("/my-bookings?bookingId=42");
    expect(email.text).toMatch(/View menu: https?:\/\/[^\s]+\/menu\?slotId=7/);
    expect(email.text).toContain("/my-bookings?bookingId=42");
    expect(email.text).toContain("please contact the hut before your visit");
  });

  it("addresses the reservation holder with the reference and meal slot", () => {
    const email = buildMenuUpdateEmail({ reservation, menu: { content } });

    expect(email.to).toBe("ada@example.com");
    expect(email.html).toContain('src="cid:menu-update-warning"');
    expect(email.subject).toBe(
      "Menu updated for booking #42 - Dinner, Thursday 5 November 2026",
    );
    expect(email.text).toContain("Hello Ada Rossi,");
    expect(email.text).toContain(
      [
        "Booking reference: #42",
        "Date: Thursday 5 November 2026",
        "Meal service: Dinner, 19:00-21:00",
        "Party size: 3",
      ].join("\n"),
    );
    expect(email.text).toContain(
      "Please quote booking reference #42 if you need to contact the hut.",
    );
    expect(email.text).not.toContain("Menu type:");
  });

  it.each(["{", '{"type":"Unknown"}', "null"])(
    "rejects invalid structured menu details",
    (detailsJson) => {
      expect(() =>
        buildMenuUpdateEmail({ reservation, menu: { content, detailsJson } }),
      ).toThrow();
    },
  );

  it("gives the updated menu as plain text without formatting marks", () => {
    const { text } = buildMenuUpdateEmail({ reservation, menu: { content } });

    expect(text).toContain(
      [
        "Updated menu:",
        "Today",
        "Barley Soup with speck",
        "",
        "- Polenta — corn (Allergens: milk)",
        "  - Mountain cheese",
        "- Pasta <al dente> 5* mac_and_cheese",
        "",
      ].join("\n"),
    );
  });

  it("renders the menu formatting as escaped HTML", () => {
    const { html } = buildMenuUpdateEmail({
      reservation: { ...reservation, hikerName: "Ada <b>Rossi</b>" },
      menu: { content },
    });

    expect(html).toContain("Hello Ada &lt;b&gt;Rossi&lt;/b&gt;,");
    expect(html).toContain('<p style="margin:0px 0 4px 0px;">Today</p>');
    expect(html).toContain(
      '<p style="margin:0px 0 4px 0px;"><strong>Barley Soup</strong> with <em>speck</em></p>',
    );
    expect(html).toContain(
      '<p style="margin:12px 0 4px 0px;">&bull;&nbsp;<strong>Polenta</strong> — corn (Allergens: milk)</p>',
    );
    expect(html).toContain(
      '<p style="margin:0px 0 4px 18px;">&bull;&nbsp;<em>Mountain cheese</em></p>',
    );
    expect(html).toContain(
      "&bull;&nbsp;Pasta &lt;al dente&gt; 5* mac_and_cheese</p>",
    );
    expect(html).toContain("cid:mountain-hut-logo");
    expect(html).not.toContain("<al dente>");
  });

  it("preserves empty items, alternate markers and nested indentation", () => {
    const { text, html } = buildMenuUpdateEmail({
      reservation,
      menu: { content: "-   \n\t+  Cheese\n* Soup" },
    });

    expect(text).toContain("Updated menu:\n- \n  - Cheese\n- Soup\n");
    expect(html).toContain(
      '<p style="margin:0px 0 4px 18px;">&bull;&nbsp;Cheese</p>',
    );
  });

  it("treats a long list-like line with a line separator as plain text", () => {
    const line = `- ${" ".repeat(30000)}Dish\u2028Extra`;
    const { text, html } = buildMenuUpdateEmail({
      reservation,
      menu: { content: line },
    });

    expect(text).toContain(`Updated menu:\n${line}\n`);
    expect(html).not.toContain("&bull;&nbsp;");
  });

  it("accepts underscores for bold and italic text", () => {
    const { text, html } = buildMenuUpdateEmail({
      reservation,
      menu: { content: "__Soup__ of the _day_" },
    });

    expect(text).toContain("Updated menu:\nSoup of the day\n");
    expect(html).toContain("<strong>Soup</strong> of the <em>day</em>");
  });

  it.each([
    ["no email address", { hikerEmail: null }],
    ["a blank email address", { hikerEmail: " " }],
    ["a blank hiker name", { hikerName: " " }],
    ["an invalid booking ID", { id: 0 }],
    ["an invalid booking date", { bookingDate: "05/11/2026" }],
    ["an invalid party size", { partySize: 1.5 }],
    ["a missing meal service name", { slotName: "" }],
    ["a missing start time", { slotStartTime: "" }],
  ])("rejects a reservation with %s", (_, change) => {
    expect(() =>
      buildMenuUpdateEmail({
        reservation: { ...reservation, ...change },
        menu: { content },
      }),
    ).toThrow();
  });

  it("rejects a blank menu", () => {
    expect(() =>
      buildMenuUpdateEmail({ reservation, menu: { content: " \n " } }),
    ).toThrow("The updated menu is required.");
  });
});
