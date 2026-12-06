import { act, cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import MenuEditor from "../../src/components/menu/MenuEditor.jsx";
import MenuMarkdown from "../../src/components/menu/MenuMarkdown.jsx";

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

it("reopens saved bold, italic and nested lists unchanged", () => {
  render(
    <MenuEditor
      initialContent={"- **Main course**\n  - *Polenta*\n    1. Cheese"}
    />,
  );

  const editorItem = within(screen.getByRole("textbox")).getByText("Cheese");
  expect(editorItem.closest("ol")?.closest("li")?.textContent).toContain(
    "Polenta",
  );
  expect(within(screen.getByRole("textbox")).getByText("Main course").tagName).toBe(
    "STRONG",
  );

  const preview = within(
    screen.getByRole("region", { name: "Public preview" }),
  );
  expect(preview.getByText("Polenta").tagName).toBe("EM");
  expect(preview.getByText("Cheese").closest("ol")?.parentElement?.tagName).toBe(
    "LI",
  );
});

it("keeps lines typed with Markdown markers as plain text after reopening", () => {
  const onChange = vi.fn();
  render(<MenuEditor onChange={onChange} />);

  const lines = ["# Soup of the day", "1986. A good year", "---"];
  const paragraph = (/** @type {object[]} */ content) => ({
    type: "paragraph",
    content,
  });
  const text = (/** @type {string} */ value) => ({ type: "text", text: value });

  // Typing cannot be simulated in jsdom, so edit through the Tiptap editor.
  act(() => {
    screen.getByRole("textbox").editor.commands.setContent({
      type: "doc",
      content: [
        ...lines.map((line) => paragraph([text(line)])),
        paragraph([text("Salad"), { type: "hardBreak" }, text("- on the side")]),
      ],
    });
  });

  const preview = within(
    screen.getByRole("region", { name: "Public preview" }),
  );
  for (const line of lines) {
    expect(preview.getByText(line).tagName).toBe("P");
  }
  const brokenLine = preview.getByText(/- on the side/);
  expect(brokenLine.tagName).toBe("P");
  expect(brokenLine.querySelector("br")).not.toBeNull();
  expect(preview.queryByRole("list")).toBeNull();

  const markdown = onChange.mock.lastCall?.[0];
  cleanup();
  render(<MenuEditor initialContent={markdown} />);

  const reopened = screen.getByRole("textbox");
  expect(
    [...reopened.querySelectorAll("p")].map((line) => line.textContent),
  ).toEqual([...lines, "Salad- on the side"]);
  expect(reopened.querySelector("br")).not.toBeNull();
});

it("opens headings saved through the API as paragraphs", () => {
  render(
    <MenuEditor
      initialContent={"# Dinner\n## **Chef's** special\nToday\n===\n\n- Polenta"}
    />,
  );

  const editor = screen.getByRole("textbox");
  expect(
    [...editor.children]
      .filter((line) => line.tagName === "P")
      .map((line) => line.textContent),
  ).toEqual(["Dinner", "Chef's special", "Today"]);
  expect(within(editor).getByText("Chef's").tagName).toBe("STRONG");
  expect(within(editor).getByText("Polenta").closest("ul")).not.toBeNull();

  const preview = within(
    screen.getByRole("region", { name: "Public preview" }),
  );
  for (const line of ["Dinner", "Today"]) {
    expect(preview.getByText(line).tagName).toBe("P");
  }
});

it("renders nested lists and ignores raw HTML", () => {
  render(<MenuMarkdown content={"- Main course\n  - Polenta\n\n<img src=x>"} />);

  const item = screen.getByText("Polenta");
  expect(item.closest("ul")?.parentElement?.tagName).toBe("LI");
  expect(screen.queryByRole("img")).toBeNull();
});
