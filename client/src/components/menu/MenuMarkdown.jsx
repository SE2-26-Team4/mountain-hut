import Markdown from "react-markdown";

const headings = ["h1", "h2", "h3", "h4", "h5", "h6"];

const allowedElements = [
  "p",
  "strong",
  "em",
  "ul",
  "ol",
  "li",
  "br",
  ...headings,
];

// Menus saved through the API may contain headings: show them as paragraphs,
// as the staff editor does, so consecutive headings stay on separate lines.
const components = Object.fromEntries(
  headings.map((heading) => [heading, "p"]),
);

/**
 * @param {{ content: string }} props
 */
export default function MenuMarkdown({ content }) {
  return (
    <Markdown
      allowedElements={allowedElements}
      components={components}
      skipHtml
      unwrapDisallowed
    >
      {content}
    </Markdown>
  );
}
