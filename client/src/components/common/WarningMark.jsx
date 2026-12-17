/** @param {{ triangle?: boolean }} props */
export default function WarningMark({ triangle = false }) {
  return (
    <span
      className={`mh-success-check mh-warning-mark${triangle ? " mh-warning-mark-triangle" : ""}`}
      aria-hidden="true"
    >
      <i className={triangle ? "bi bi-exclamation-triangle" : "bi bi-exclamation-lg"} />
    </span>
  );
}
