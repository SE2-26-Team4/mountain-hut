import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import MenuEditor from "../../src/components/menu/MenuEditor.jsx";

afterEach(cleanup);

it.each([
  ["Bulleted list", "UL"],
  ["Numbered list", "OL"],
])("updates the preview and emits Markdown when applying %s", (label, tag) => {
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
  expect(onChange).toHaveBeenLastCalledWith(expect.stringMatching(/[-*]|1\./));
});

it("supports bold and italic with the preview hidden", () => {
  render(<MenuEditor showPreview={false} />);

  for (const label of ["Bold", "Italic"]) {
    const button = screen.getByRole("button", { name: label });
    fireEvent.click(button);
    expect(button.getAttribute("aria-pressed")).toBe("true");
  }

  expect(screen.queryByRole("region", { name: "Public preview" })).toBeNull();
});

it("indents and outdents the second list item with the formatting buttons", () => {
  const onChange = vi.fn();
  render(<MenuEditor onChange={onChange} />);
  const editor = screen.getByRole("textbox", { name: "Menu text" });

  fireEvent.paste(editor, {
    clipboardData: {
      getData: (type) =>
        type === "text/html" ? "<ul><li>Soup</li><li>Polenta</li></ul>" : "",
    },
  });

  const indent = screen.getByRole("button", { name: "Indent list item" });
  const outdent = screen.getByRole("button", { name: "Outdent list item" });
  expect(indent.disabled).toBe(false);

  fireEvent.click(indent);
  const preview = within(
    screen.getByRole("region", { name: "Public preview" }),
  );
  expect(preview.getAllByRole("list")).toHaveLength(2);
  expect(outdent.disabled).toBe(false);

  fireEvent.click(outdent);
  expect(preview.getAllByRole("list")).toHaveLength(1);
  expect(
    preview.getAllByRole("listitem").map((item) => item.textContent),
  ).toEqual(["Soup", "Polenta"]);
  expect(onChange).toHaveBeenCalled();
});
