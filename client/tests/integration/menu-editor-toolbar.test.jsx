import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import MenuEditor from "../../src/components/menu/MenuEditor.jsx";

afterEach(cleanup);

it.each([
  ["Bulleted list", "UL"],
  ["Numbered list", "OL"],
])(
  "updates the preview and emits Markdown when applying %s",
  (label, tag) => {
    const onChange = vi.fn();
    render(<MenuEditor initialContent="Polenta" onChange={onChange} />);

    const button = screen.getByRole("button", { name: label });
    expect(fireEvent.mouseDown(button)).toBe(false);
    fireEvent.click(button);

    const preview = within(
      screen.getByRole("region", { name: "Public preview" }),
    );
    expect(preview.getByRole("list").tagName).toBe(tag);
    expect(preview.getByRole("listitem").textContent).toBe("Polenta");
    expect(onChange).toHaveBeenLastCalledWith(
      expect.stringMatching(/[-*]|1\./),
    );
  },
);

it("supports bold and italic with the preview hidden", () => {
  render(<MenuEditor showPreview={false} />);

  for (const label of ["Bold", "Italic"]) {
    const button = screen.getByRole("button", { name: label });
    fireEvent.click(button);
    expect(button.getAttribute("aria-pressed")).toBe("true");
  }

  expect(screen.queryByRole("region", { name: "Public preview" })).toBeNull();
});
