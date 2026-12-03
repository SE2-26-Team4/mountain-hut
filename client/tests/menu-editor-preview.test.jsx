import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";

import MenuEditor from "../src/components/menu/MenuEditor.jsx";
import MenuMarkdown from "../src/components/menu/MenuMarkdown.jsx";

afterEach(cleanup);

it("shows an empty preview and exposes the formatting toolbar", () => {
  render(<MenuEditor />);

  expect(screen.getByText("Your menu will appear here.")).toBeTruthy();
  const toolbar = within(
    screen.getByRole("group", { name: "Menu formatting" }),
  );
  expect(toolbar.getByRole("button", { name: "Bold" })).toBeTruthy();
  expect(toolbar.getByRole("button", { name: "Italic" })).toBeTruthy();
  expect(toolbar.getByRole("button", { name: "Bulleted list" })).toBeTruthy();
});

it("renders the initial text as formatted Markdown in the public preview", () => {
  render(<MenuEditor initialContent="**Soup** and *bread*" />);

  const preview = within(
    screen.getByRole("region", { name: "Public preview" }),
  );
  expect(preview.getByText("Soup").tagName).toBe("STRONG");
  expect(preview.getByText("bread").tagName).toBe("EM");
});

it("renders nested lists and ignores raw HTML", () => {
  render(<MenuMarkdown content={"- Main course\n  - Polenta\n\n<img src=x>"} />);

  const item = screen.getByText("Polenta");
  expect(item.closest("ul")?.parentElement?.tagName).toBe("LI");
  expect(screen.queryByRole("img")).toBeNull();
});
