import { Alert } from "react-bootstrap";

/** @param {{ message?: string | null }} props */
export default function ModalActionError({ message }) {
  if (!message) return null;

  return (
    <div className="position-absolute top-100 start-0 end-0 px-3 pt-2">
      <Alert variant="danger" className="mb-0 shadow-sm">
        {message}
      </Alert>
    </div>
  );
}
