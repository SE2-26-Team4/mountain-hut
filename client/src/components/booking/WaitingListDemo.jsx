import { useEffect, useState } from "react";

import { isBeforeMealSlotStart } from "../../utils/meal-slot-menu.js";
import WaitingListCard from "./WaitingListCard.jsx";
import { readDemoEntries, saveDemoEntries } from "./waiting-list-demo-store.js";

/** @typedef {import("./waiting-list-demo-store.js").DemoWaitingEntry} DemoWaitingEntry */

/** @param {DemoWaitingEntry} entry */
function canAccept(entry) {
  return entry.status === "offered"
    && Date.now() < (entry.offerExpiresAt ?? 0)
    && canJoinMeal(entry);
}

/** @param {DemoWaitingEntry} entry */
function canJoinMeal(entry) {
  return isBeforeMealSlotStart({ slotDate: entry.bookingDate, startTime: entry.startTime });
}

/** @param {{ hikerId: number }} props */
export default function WaitingListDemo({ hikerId }) {
  const [entries, setEntries] = useState(() => readDemoEntries(hikerId));
  const [message, setMessage] = useState("");
  const [clock, setClock] = useState(() => Date.now());

  useEffect(() => {
    saveDemoEntries(hikerId, entries);
  }, [hikerId, entries]);

  useEffect(() => {
    const interval = window.setInterval(() => setClock(Date.now()), 1000);
    return () => window.clearInterval(interval);
  }, []);

  const visibleEntries = entries.map((entry) => {
    const expired = entry.status === "offered" &&
      (clock >= (entry.offerExpiresAt ?? 0) || !canJoinMeal(entry));
    const mealStarted = entry.status === "waiting" && !canJoinMeal(entry);
    return expired || mealStarted
      ? { ...entry, status: /** @type {const} */ ("expired") }
      : entry;
  });

  /** @param {DemoWaitingEntry} entry @param {Partial<DemoWaitingEntry>} values */
  function update(entry, values) {
    setEntries((current) => current.map((item) =>
      item.id === entry.id ? { ...item, ...values } : item,
    ));
  }

  const offers = visibleEntries.filter((entry) => entry.status === "offered");
  const otherEntries = visibleEntries.filter((entry) => entry.status !== "offered");

  /** @param {DemoWaitingEntry} entry */
  function renderCard(entry) {
    return (
      <WaitingListCard
        entry={entry}
        onWithdraw={() => {
          setEntries((current) => current.filter((item) => item.id !== entry.id));
          setMessage("Waiting list request withdrawn.");
        }}
        onAccept={() => {
          if (!canAccept(entry)) {
            update(entry, { status: "expired" });
            setMessage("This offer has expired.");
            return;
          }
          update(entry, { status: "confirmed" });
          setMessage("Demo reservation confirmed.");
        }}
      />
    );
  }

  return (
    <>
      {message && <p role="status">{message}</p>}

      {offers.length > 0 && (
        <section className="mb-5" aria-labelledby="waiting-list-offer-title">
          <div
            className={offers.length > 1
              ? "mh-waiting-list-offer mh-waiting-list-offer-multiple mx-auto"
              : "mh-waiting-list-offer mx-auto"}
          >
            <h2 id="waiting-list-offer-title" className="h3 text-center">
              {offers.length === 1 ? "You have a table offer" : "You have table offers"}
            </h2>
            <p className="text-center text-secondary mb-4">
              We’re holding seats for your group. Accept the offer by the
              deadline to confirm your booking.
            </p>

            <div className="row g-3">
              {offers.map((entry) => (
                <div
                  key={entry.id}
                  className={offers.length > 1 ? "col-12 col-lg-6 d-flex flex-column" : "col-12 d-flex flex-column"}
                >
                  {renderCard(entry)}
                  <button
                    type="button"
                    className="btn btn-link align-self-start mt-2 px-0"
                    onClick={() => update(entry, { status: "expired" })}
                  >
                    Simulate expiry
                  </button>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {otherEntries.length > 0 && (
        <section className="mb-4" aria-labelledby="waiting-list-demo-title">
          <h2 id="waiting-list-demo-title" className="h4">Waiting list · demo</h2>
          <div className="row g-3">
            {otherEntries.map((entry) => (
              <div
                key={entry.id}
                className="col-12 col-xl-4 mh-booking-column d-flex flex-column"
              >
                {renderCard(entry)}
                {entry.status === "waiting" && (
                  <button
                    type="button"
                    className="btn btn-link align-self-start mt-2 px-0"
                    onClick={() => update(entry, {
                      status: "offered",
                      offerExpiresAt: Date.now() + 6 * 60 * 60 * 1000,
                    })}
                  >
                    Simulate offer
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      )}
    </>
  );
}
