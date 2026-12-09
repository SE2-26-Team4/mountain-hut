import { useEffect, useId, useState } from "react";
import { Button, Col, Form, Modal, Row } from "react-bootstrap";

import MenuAPI from "../../API/menu-api.js";
import { formatBookingDate } from "../../utils/format-booking-date.js";
import { formatMealTimeRange } from "../../utils/format-meal-slot.js";
import MenuEditor from "./MenuEditor.jsx";
import MenuDetails from "./MenuDetails.jsx";
import {
  allergenOptions,
  createDish,
  createMenu,
} from "../../utils/menu-draft.js";
import ModalActionError from "../common/ModalActionError.jsx";
import CancellationMark from "../common/CancellationMark.jsx";

/** @typedef {import("../../models/models.js").MenuEditorDetailsDTO} StaffMenu */
/** @typedef {StaffMenu["dishes"][number]} MenuDish */
/** @typedef {import("../../utils/menu-draft.js").MenuImage} MenuImage */

/**
 * @param {{
 *   slot: import("../../API/capacity-api.js").ConfiguredMealSlot,
 *   date: string,
 *   initialMenu?: StaffMenu,
 *   previousMenus: import("../../models/models.js").PreviousMealSlotMenuDTO[],
 *   previousMenusError: string,
 *   onHide: () => void,
 *   onSave: (menu: StaffMenu) => Promise<boolean>,
 *   isSubmitting: boolean,
 *   requestError: string,
 *   onDelete?: () => Promise<void>,
 * }} props
 */
export default function MenuEditorModal({
  slot,
  date,
  initialMenu,
  previousMenus,
  previousMenusError,
  onHide,
  onSave,
  isSubmitting,
  requestError,
  onDelete,
}) {
  const titleId = useId();
  const [draft, setDraft] = useState(() => initialMenu ?? createMenu());
  const [collapsedDishIds, setCollapsedDishIds] = useState(
    () => new Set(initialMenu?.dishes.map((dish) => dish.id) ?? []),
  );

  /** @param {string} dishId */
  function toggleDish(dishId) {
    setCollapsedDishIds((current) => {
      const next = new Set(current);

      if (next.has(dishId)) {
        next.delete(dishId);
      } else {
        next.add(dishId);
      }

      return next;
    });
  }
  const [notesRevision, setNotesRevision] = useState(0);
  const [match, setMatch] = useState("name");
  const [order, setOrder] = useState("recent");
  const [beforeReuse, setBeforeReuse] = useState(
    /** @type {StaffMenu | null} */ (null),
  );
  const [images, setImages] = useState(/** @type {MenuImage[]} */ ([]));
  const [libraryLoadError, setLibraryLoadError] = useState("");
  const [demoImages, setDemoImages] = useState(/** @type {MenuImage[]} */ ([]));

  useEffect(() => {
    const controller = new AbortController();

    async function loadDemoImages() {
      try {
        const response = await fetch("/api/demo/menu-images", {
          signal: controller.signal,
        });
        if (!response.ok) return;

        const { images } = await response.json();
        if (!controller.signal.aborted) setDemoImages(images);
      } catch {
        // The local image library is still available.
      }
    }

    void loadDemoImages();
    void MenuAPI.getMenuImages(controller.signal).then(
      (storedImages) => {
        if (!controller.signal.aborted) setImages(storedImages);
      },
      (error) => {
        if (!controller.signal.aborted) {
          setLibraryLoadError(
            error instanceof Error
              ? error.message
              : "Could not load the image library.",
          );
        }
      },
    );
    return () => controller.abort();
  }, []);
  const [photoDishId, setPhotoDishId] = useState("");
  const [selectedImageId, setSelectedImageId] = useState("");
  const [imageToDelete, setImageToDelete] = useState("");
  const [uploading, setUploading] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [imageError, setImageError] = useState("");

  const timeRange = formatMealTimeRange(slot.startTime, slot.endTime);
  const selectedDate = formatBookingDate(date);
  const slotName = slot.name.trim().toLowerCase();
  const [customAllergens, setCustomAllergens] = useState(
    /** @type {string[]} */ ([]),
  );
  const [removedAllergensByDish, setRemovedAllergensByDish] = useState(
    /** @type {Record<string, string[]>} */ ({}),
  );

  const availableAllergens = [
    ...new Set([
      ...allergenOptions,
      ...customAllergens,
      ...draft.dishes.flatMap((dish) => dish.allergens),
    ]),
  ];

  const source = previousMenus
    .filter((item) => {
      if (match === "any") return true;
      if (item.slotName.trim().toLowerCase() !== slotName) return false;

      return (
        match !== "exact" ||
        (item.startTime === slot.startTime && item.endTime === slot.endTime)
      );
    })
    .at(order === "recent" ? 0 : -1);

  const namedDishes = draft.dishes.filter((dish) => dish.name.trim());
  const unnamedDishIndex = draft.dishes.findIndex(
    (dish) =>
      !dish.name.trim() &&
      (dish.ingredients.trim() || dish.allergens.length > 0 || dish.imageId),
  );

  const saveBlockedReason =
    unnamedDishIndex !== -1
      ? `Enter a name for dish ${unnamedDishIndex + 1} or remove it before saving.`
      : !namedDishes.length && !draft.notes.trim()
        ? "Add at least one dish or write a menu note."
        : "";
  const libraryImages = [
    ...demoImages.filter((image) => image.inLibrary !== false),
    ...images,
  ];
  const photosById = new Map(
    [...demoImages, ...images].map((image) => [image.id, image]),
  );

  /** @param {string} imageId */
  function getDishPhoto(imageId) {
    if (!imageId) return undefined;

    const libraryPhoto = photosById.get(imageId);
    if (libraryPhoto || imageId.startsWith("demo-")) return libraryPhoto;

    return {
      id: imageId,
      name: "Dish photo",
      src: MenuAPI.getMenuImageUrl(imageId),
    };
  }

  const editingPhotoDish = draft.dishes.find((dish) => dish.id === photoDishId);
  const currentDishPhoto = getDishPhoto(editingPhotoDish?.imageId ?? "");
  const imageIdsUsedByThisMenu = new Set([
    ...draft.dishes.map((dish) => dish.imageId),
    ...(initialMenu?.dishes.map((dish) => dish.imageId) ?? []),
  ]);

  /**
   * @param {string} id
   * @param {Partial<MenuDish>} changes
   */
  function updateDish(id, changes) {
    setDraft((current) => ({
      ...current,
      dishes: current.dishes.map((dish) =>
        dish.id === id ? { ...dish, ...changes } : dish,
      ),
    }));
  }

  /** @param {StaffMenu} menu */
  function replaceDraft(menu) {
    setDraft(menu);
    setCollapsedDishIds(new Set(menu.dishes.slice(1).map((dish) => dish.id)));
    setNotesRevision((revision) => revision + 1);
  }

  function reuseMenu() {
    if (!source) return;

    // [REQUIREMENT] MH-10: Staff can reuse a previous menu as an editable draft.
    const menu = source.details ?? { ...createMenu(), notes: source.content };

    setBeforeReuse(draft);
    replaceDraft({
      ...menu,
      dishes: menu.dishes.map((dish) => ({
        ...dish,
        id: crypto.randomUUID(),
        allergens: [...dish.allergens],
      })),
    });
  }

  /** @param {MenuDish} dish */
  function openLibrary(dish) {
    setPhotoDishId(dish.id);
    setSelectedImageId(dish.imageId);
    setImageToDelete("");
    setImageError("");
  }

  /** @param {import("react").ChangeEvent<HTMLInputElement>} event */
  async function uploadImage(event) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;

    if (
      !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
      file.size > 500 * 1024
    ) {
      setImageError("Choose a JPG, PNG or WebP image up to 500 KB.");
      return;
    }

    setImageError("");
    setUploading(true);
    try {
      const image = await MenuAPI.uploadMenuImage(file);
      setImages((current) => [...current, image]);
      setSelectedImageId(image.id);
    } catch (error) {
      setImageError(
        error instanceof Error ? error.message : "Could not upload the image.",
      );
    } finally {
      setUploading(false);
    }
  }

  async function deleteImage() {
    if (!imageToDelete || uploading) return;

    if (imageIdsUsedByThisMenu.has(imageToDelete)) {
      setImageError(
        "Remove the photo from this menu and save before removing it from the library.",
      );
      setImageToDelete("");
      return;
    }

    setImageError("");
    setUploading(true);
    try {
      await MenuAPI.removeMenuImage(imageToDelete);
      setDemoImages((current) =>
        current.map((image) =>
          image.id === imageToDelete ? { ...image, inLibrary: false } : image,
        ),
      );
      setImages((current) =>
        current.filter((image) => image.id !== imageToDelete),
      );
      setSelectedImageId((current) =>
        current === imageToDelete ? "" : current,
      );
      setImageToDelete("");
    } catch (error) {
      setImageError(
        error instanceof Error ? error.message : "Could not remove the image.",
      );
    } finally {
      setUploading(false);
    }
  }

  async function saveMenu() {
    if (isSubmitting || confirmDelete) return;

    if (unnamedDishIndex !== -1) {
      const { id } = draft.dishes[unnamedDishIndex];

      setCollapsedDishIds((current) => {
        const next = new Set(current);
        next.delete(id);
        return next;
      });

      requestAnimationFrame(() => {
        document.getElementById(`name-${id}`)?.focus();
      });

      return;
    }

    if (saveBlockedReason) return;

    await onSave({ ...draft, dishes: namedDishes });
  }

  return (
    <>
      <Modal
        show
        size="xl"
        centered
        scrollable
        onHide={isSubmitting ? undefined : onHide}
        backdrop={isSubmitting ? "static" : true}
        keyboard={!isSubmitting}
        aria-labelledby={titleId}
        dialogClassName="mh-staff-menu-dialog"
      >
        <Modal.Header
          closeButton={!isSubmitting}
          className="position-relative z-3"
        >
          <Modal.Title id={titleId}>
            {initialMenu ? "Edit menu" : "Add menu"}
          </Modal.Title>
          <ModalActionError message={confirmDelete ? "" : requestError} />
        </Modal.Header>

        <Modal.Body>
          <div className="bg-body-tertiary rounded p-3 mb-3">
            <div className="text-secondary small">Selected time slot</div>
            <strong>
              {slot.name} · {selectedDate} · {timeRange}
            </strong>
          </div>

          <section
            className="mh-staff-menu-reuse cap-previous-configuration mb-3"
            aria-label="Previous menu"
          >
            <span className="cap-table-symbol" aria-hidden="true">
              <i className="bi bi-clock-history" />
            </span>

            <div className="flex-grow-1">
              <h3 className="h6 mb-2">Previous menu</h3>

              <div className="cap-reuse-controls">
                <Form.Group controlId={`${titleId}-match`}>
                  <Form.Label className="small mb-1">
                    Match previous slot
                  </Form.Label>
                  <Form.Select
                    value={match}
                    disabled={isSubmitting || Boolean(beforeReuse)}
                    onChange={(event) => setMatch(event.target.value)}
                  >
                    <option value="name">Same name, any time</option>
                    <option value="exact">Same name and time</option>
                    <option value="any">Any service</option>
                  </Form.Select>
                </Form.Group>

                <Form.Group controlId={`${titleId}-order`}>
                  <Form.Label className="small mb-1">Menu order</Form.Label>
                  <Form.Select
                    value={order}
                    disabled={isSubmitting || Boolean(beforeReuse)}
                    onChange={(event) => setOrder(event.target.value)}
                  >
                    <option value="recent">Most recent</option>
                    <option value="oldest">Oldest first</option>
                  </Form.Select>
                </Form.Group>

                <button
                  type="button"
                  className="cap-primary"
                  disabled={isSubmitting || (!beforeReuse && !source)}
                  onClick={() => {
                    if (beforeReuse) {
                      replaceDraft(beforeReuse);
                      setBeforeReuse(null);
                    } else {
                      reuseMenu();
                    }
                  }}
                >
                  <i
                    className={
                      beforeReuse
                        ? "bi bi-arrow-counterclockwise"
                        : "bi bi-arrow-repeat"
                    }
                    aria-hidden="true"
                  />
                  {beforeReuse ? "Undo reuse" : "Reuse menu"}
                </button>
              </div>

              <p className="small text-secondary mt-2 mb-0" role="status">
                {source
                  ? `From ${source.slotName} · ${formatBookingDate(source.slotDate)} · ${formatMealTimeRange(source.startTime, source.endTime)}`
                  : previousMenusError ||
                    "No previous menus match these criteria."}
              </p>
            </div>
          </section>

          <fieldset className="mb-3">
            <legend className="h6">Menu type</legend>
            {
              /** @type {const} */ (["Set menu", "À la carte"]).map(
                (type, index) => (
                  <Form.Check
                    key={type}
                    inline
                    type="radio"
                    name={`${titleId}-menu-type`}
                    id={`${titleId}-type-${index}`}
                    label={type}
                    checked={draft.type === type}
                    onChange={() =>
                      setDraft((current) => ({ ...current, type }))
                    }
                  />
                ),
              )
            }
          </fieldset>

          <Row className="g-3">
            <Col md={7}>
              <h3 className="h6 mb-2">Dishes</h3>

              {draft.dishes.map((dish, index) => {
                const isCollapsed = collapsedDishIds.has(dish.id);
                const fieldsId = `${titleId}-dish-fields-${dish.id}`;
                const dishLabel = dish.name.trim()
                  ? `Dish ${index + 1} — ${dish.name.trim()}`
                  : `Dish ${index + 1}`;

                return (
                  <fieldset key={dish.id} className="mh-staff-menu-dish mb-2">
                    <legend className="small fw-semibold mb-0">
                      <button
                        type="button"
                        className="btn btn-link d-flex w-100 align-items-center justify-content-between gap-2 p-0 text-start text-body text-decoration-none"
                        aria-expanded={!isCollapsed}
                        aria-controls={fieldsId}
                        onClick={() => toggleDish(dish.id)}
                      >
                        <span>{dishLabel}</span>
                        <i
                          className={`bi ${isCollapsed ? "bi-chevron-right" : "bi-chevron-down"} d-flex align-items-center flex-shrink-0 lh-1`}
                          aria-hidden="true"
                        />
                      </button>
                    </legend>

                    <div id={fieldsId} hidden={isCollapsed} className="pt-2">
                      <Form.Group
                        controlId={`name-${dish.id}`}
                        className="mb-2"
                      >
                        <Form.Label className="small mb-1">
                          Dish name
                        </Form.Label>
                        <Form.Control
                          value={dish.name}
                          isInvalid={index === unnamedDishIndex}
                          aria-describedby={
                            index === unnamedDishIndex
                              ? `dish-name-error-${dish.id}`
                              : undefined
                          }
                          onChange={(event) =>
                            updateDish(dish.id, { name: event.target.value })
                          }
                        />
                        {index === unnamedDishIndex && (
                          <Form.Control.Feedback
                            type="invalid"
                            id={`dish-name-error-${dish.id}`}
                          >
                            Enter a name for this dish.
                          </Form.Control.Feedback>
                        )}
                      </Form.Group>

                      <Form.Group
                        controlId={`ingredients-${dish.id}`}
                        className="mb-2"
                      >
                        <Form.Label className="small mb-1">
                          Ingredients
                        </Form.Label>
                        <Form.Control
                          value={dish.ingredients.toLowerCase()}
                          onChange={(event) =>
                            updateDish(dish.id, {
                              ingredients: event.target.value,
                            })
                          }
                        />
                      </Form.Group>

                      <details className="mb-2">
                        <summary>
                          {dish.allergens.length
                            ? `Allergens · ${dish.allergens.join(", ").toLowerCase()}`
                            : "Select allergens"}
                        </summary>

                        <div className="mh-staff-menu-allergens pt-2">
                          {availableAllergens
                            .filter(
                              (allergen) =>
                                dish.allergens.includes(allergen) ||
                                !removedAllergensByDish[dish.id]?.includes(
                                  allergen,
                                ),
                            )
                            .map((allergen, allergenIndex) => (
                              <div
                                key={allergen}
                                className="d-flex align-items-center justify-content-between gap-2"
                              >
                                <Form.Check
                                  id={`allergen-${dish.id}-${allergenIndex}`}
                                  label={allergen}
                                  checked={dish.allergens.includes(allergen)}
                                  onChange={(event) =>
                                    updateDish(dish.id, {
                                      allergens: event.currentTarget.checked
                                        ? [...dish.allergens, allergen]
                                        : dish.allergens.filter(
                                            (value) => value !== allergen,
                                          ),
                                    })
                                  }
                                />
                                {!allergenOptions.includes(allergen) && (
                                  <Button
                                    type="button"
                                    variant="outline-danger"
                                    size="sm"
                                    aria-label={`Remove ${allergen} from dish ${index + 1}`}
                                    onClick={() => {
                                      updateDish(dish.id, {
                                        allergens: dish.allergens.filter(
                                          (value) => value !== allergen,
                                        ),
                                      });
                                      setRemovedAllergensByDish((current) => ({
                                        ...current,
                                        [dish.id]: [
                                          ...(current[dish.id] ?? []),
                                          allergen,
                                        ],
                                      }));
                                    }}
                                  >
                                    <i
                                      className="bi bi-trash"
                                      aria-hidden="true"
                                    />
                                  </Button>
                                )}
                              </div>
                            ))}
                        </div>
                        <Form
                          className="d-flex flex-wrap align-items-end gap-2 mt-3"
                          onSubmit={(event) => {
                            event.preventDefault();

                            const form = event.currentTarget;
                            const name = String(
                              new FormData(form).get("allergen") ?? "",
                            )
                              .trim()
                              .replace(/\s+/g, " ");

                            if (!name) return;

                            const existing = availableAllergens.find(
                              (option) =>
                                option.toLowerCase() === name.toLowerCase(),
                            );
                            const allergen = existing ?? name;
                            setRemovedAllergensByDish((current) => ({
                              ...current,
                              [dish.id]: (current[dish.id] ?? []).filter(
                                (value) => value !== allergen,
                              ),
                            }));

                            if (!existing) {
                              setCustomAllergens((current) => [
                                ...current,
                                allergen,
                              ]);
                            }

                            if (!dish.allergens.includes(allergen)) {
                              updateDish(dish.id, {
                                allergens: [...dish.allergens, allergen],
                              });
                            }

                            form.reset();
                          }}
                        >
                          <Form.Group
                            controlId={`custom-allergen-${dish.id}`}
                            className="flex-grow-1"
                          >
                            <Form.Label className="small mb-1">
                              New allergen
                            </Form.Label>
                            <Form.Control
                              name="allergen"
                              placeholder="e.g. Kiwi"
                              size="sm"
                              maxLength={60}
                              required
                            />
                          </Form.Group>

                          <Button
                            type="submit"
                            variant="outline-secondary"
                            size="sm"
                          >
                            <i
                              className="bi bi-plus-lg me-2"
                              aria-hidden="true"
                            />
                            Add allergen
                          </Button>
                        </Form>
                      </details>

                      <div className="mt-3">
                        <div className="form-label small mb-1">Dish photo</div>

                        <Button
                          type="button"
                          variant="outline-secondary"
                          className="d-inline-flex flex-column align-items-center gap-2 p-2"
                          style={{ width: "10rem", maxWidth: "100%" }}
                          disabled={isSubmitting}
                          onClick={() => openLibrary(dish)}
                        >
                          {dish.imageId ? (
                            <>
                              <img
                                src={getDishPhoto(dish.imageId)?.src}
                                alt=""
                                className="w-100 rounded object-fit-cover"
                                style={{ aspectRatio: "10 / 7" }}
                              />
                              <span className="small">Edit photo</span>
                            </>
                          ) : (
                            <span
                              className="d-flex w-100 flex-column align-items-center justify-content-center gap-2"
                              style={{ aspectRatio: "10 / 7" }}
                            >
                              <i
                                className="bi bi-plus-lg fs-4"
                                aria-hidden="true"
                              />
                              <span className="small">Add photo</span>
                            </span>
                          )}
                        </Button>
                      </div>
                      <div className="d-flex justify-content-end mt-2">
                        <Button
                          variant="outline-danger"
                          size="sm"
                          aria-label={`Remove dish ${index + 1}`}
                          onClick={() =>
                            setDraft((current) => ({
                              ...current,
                              dishes: current.dishes.filter(
                                (item) => item.id !== dish.id,
                              ),
                            }))
                          }
                        >
                          Remove dish
                        </Button>
                      </div>
                    </div>
                  </fieldset>
                );
              })}
              <div className="py-2 mb-2">
                <Button
                  type="button"
                  variant="outline-secondary"
                  size="sm"
                  disabled={isSubmitting}
                  onClick={() => {
                    const dish = createDish();
                    setDraft((current) => ({
                      ...current,
                      dishes: [...current.dishes, dish],
                    }));
                  }}
                >
                  <i className="bi bi-plus-lg me-2" aria-hidden="true" />
                  Add dish
                </Button>
              </div>

              <details className="mt-3">
                <summary className="fw-semibold mb-2">
                  Menu notes (optional)
                </summary>
                <MenuEditor
                  key={notesRevision}
                  initialContent={draft.notes}
                  onChange={(notes) =>
                    setDraft((current) => ({ ...current, notes }))
                  }
                  showPreview={false}
                />
              </details>

              {/* [REQUIREMENT] MH-10: Staff can delete a menu for a future meal slot. */}
              {onDelete && (
                <div className="mt-3 pt-3 border-top">
                  <Button
                    type="button"
                    variant="outline-danger"
                    disabled={isSubmitting}
                    onClick={() => setConfirmDelete(true)}
                  >
                    <i className="bi bi-trash me-2" aria-hidden="true" />
                    Delete menu
                  </Button>
                </div>
              )}
            </Col>

            <Col md={5}>
              <h3 className="h6 mb-2">Public preview</h3>
              <div className="mh-staff-menu-preview">
                <div className="mh-staff-menu-preview-heading">
                  <strong>{slot.name}</strong>
                  <div className="small">
                    {selectedDate} · {timeRange}
                  </div>
                </div>

                <div className="p-3">
                  <MenuDetails
                    menu={{
                      type: draft.type,
                      notes: draft.notes,
                      dishes: namedDishes.map(({ imageId, ...dish }) => ({
                        ...dish,
                        photoUrl: getDishPhoto(imageId)?.src ?? null,
                      })),
                    }}
                  />

                  {namedDishes.length === 0 && (
                    <p className="small text-secondary mt-2 mb-0">
                      Your dishes will appear here.
                    </p>
                  )}
                </div>
              </div>
            </Col>
          </Row>
        </Modal.Body>

        <Modal.Footer>
          <div
            id={`${titleId}-save-help`}
            className={
              saveBlockedReason
                ? "w-100 small text-secondary"
                : "visually-hidden m-0"
            }
            aria-live="polite"
          >
            {saveBlockedReason}
          </div>

          <Button
            type="button"
            variant="outline-secondary"
            disabled={isSubmitting}
            onClick={onHide}
          >
            Close
          </Button>

          <Button
            type="button"
            className="mh-staff-menu-footer-primary"
            disabled={
              isSubmitting ||
              confirmDelete ||
              (unnamedDishIndex === -1 && Boolean(saveBlockedReason))
            }
            aria-describedby={
              saveBlockedReason ? `${titleId}-save-help` : undefined
            }
            onClick={saveMenu}
          >
            {isSubmitting && !confirmDelete ? "Saving…" : "Save menu"}
          </Button>
        </Modal.Footer>
      </Modal>

      {confirmDelete && onDelete && (
        <Modal
          show
          centered
          className="mh-staff-menu-library"
          backdropClassName="mh-staff-menu-library-backdrop"
          contentClassName="mh-reservation-modal"
          backdrop={isSubmitting ? "static" : true}
          keyboard={!isSubmitting}
          onHide={isSubmitting ? undefined : () => setConfirmDelete(false)}
          aria-labelledby={`${titleId}-delete-menu`}
        >
          <Modal.Header
            closeButton={!isSubmitting}
            className="mh-reservation-header mh-reservation-header-centered position-relative z-3"
          >
            <div className="flex-grow-1 text-center">
              <CancellationMark />

              <Modal.Title
                id={`${titleId}-delete-menu`}
                className="mh-reservation-title mt-3"
              >
                Delete menu?
              </Modal.Title>
            </div>

            <ModalActionError message={requestError} />
          </Modal.Header>

          <Modal.Body>
            <p className="fw-semibold">
              {slot.name} · {selectedDate} · {timeRange}
            </p>
            <p className="text-secondary mb-0">
              The saved menu will be removed from this time slot. This action
              cannot be undone.
            </p>
          </Modal.Body>

          <Modal.Footer className="justify-content-end">
            <Button
              type="button"
              variant="outline-secondary"
              disabled={isSubmitting}
              onClick={() => setConfirmDelete(false)}
            >
              Keep menu
            </Button>
            <Button
              type="button"
              variant="danger"
              disabled={isSubmitting}
              onClick={() => void onDelete()}
            >
              <i className="bi bi-trash me-2" aria-hidden="true" />
              {isSubmitting ? "Deleting…" : "Delete menu"}
            </Button>
          </Modal.Footer>
        </Modal>
      )}

      {photoDishId && (
        <Modal
          show
          centered
          scrollable
          className="mh-staff-menu-library"
          dialogClassName="mh-staff-menu-library-dialog"
          backdropClassName="mh-staff-menu-library-backdrop"
          onHide={imageToDelete ? undefined : () => setPhotoDishId("")}
          enforceFocus={!imageToDelete}
          keyboard={!imageToDelete}
          aria-labelledby={`${titleId}-library`}
        >
          <Modal.Header closeButton className="position-relative z-3">
            <Modal.Title id={`${titleId}-library`}>Image library</Modal.Title>
            <ModalActionError message={imageError || libraryLoadError} />
          </Modal.Header>

          <Modal.Body>
            {currentDishPhoto && (
              <section className="border-bottom pb-3 mb-3">
                <h3 className="h6 mb-2">Current photo</h3>

                <div className="d-flex flex-wrap align-items-end gap-3">
                  <img
                    src={currentDishPhoto.src}
                    alt=""
                    className="mh-staff-menu-thumbnail"
                  />
                  <Button
                    type="button"
                    variant="outline-danger"
                    size="sm"
                    disabled={uploading}
                    onClick={() => {
                      updateDish(photoDishId, { imageId: "" });
                      setSelectedImageId("");
                      setPhotoDishId("");
                    }}
                  >
                    Remove photo from dish
                  </Button>
                </div>
              </section>
            )}

            <h3 className="h6 mb-2">Library</h3>

            <Form.Group controlId={`${titleId}-upload`} className="mb-3">
              <Form.Label>Upload image</Form.Label>
              <Form.Control
                type="file"
                accept="image/jpeg,image/png,image/webp"
                aria-describedby={`${titleId}-upload-help`}
                disabled={uploading}
                onChange={uploadImage}
              />
              <Form.Text id={`${titleId}-upload-help`} className="d-block">
                <span className="d-block">
                  Accepted formats: JPG, PNG or WebP
                </span>
                <span className="d-block">Maximum file size: 500 KB</span>
                <span className="d-block">
                  Recommended dimensions:{" "}
                  <span className="text-nowrap">800 × 560 px</span>
                </span>
              </Form.Text>
            </Form.Group>

            {libraryImages.length === 0 && (
              <p className="text-secondary">No images in the library yet.</p>
            )}

            {libraryImages.map((image) => (
              <div
                key={image.id}
                className="d-flex align-items-center gap-2 border-bottom py-2"
              >
                <img
                  className="mh-staff-menu-thumbnail"
                  src={image.src}
                  alt=""
                />
                <Form.Check
                  type="radio"
                  name={`${titleId}-image`}
                  id={`image-${image.id}`}
                  label={image.name}
                  checked={selectedImageId === image.id}
                  onChange={() => setSelectedImageId(image.id)}
                  className="flex-grow-1 text-break"
                />
                {!imageIdsUsedByThisMenu.has(image.id) && (
                  <Button
                    type="button"
                    variant="outline-danger"
                    size="sm"
                    disabled={uploading}
                    aria-label={`Remove ${image.name} from the library`}
                    title="Remove from library"
                    onClick={() => {
                      setImageError("");
                      setImageToDelete(image.id);
                    }}
                  >
                    <i className="bi bi-trash" aria-hidden="true" />
                  </Button>
                )}
              </div>
            ))}
          </Modal.Body>

          <Modal.Footer>
            <Button
              variant="outline-secondary"
              onClick={() => setPhotoDishId("")}
            >
              Cancel
            </Button>
            <Button
              type="button"
              className="mh-staff-menu-footer-primary"
              disabled={
                uploading ||
                !libraryImages.some((image) => image.id === selectedImageId)
              }
              onClick={() => {
                updateDish(photoDishId, { imageId: selectedImageId });
                setPhotoDishId("");
              }}
            >
              Use selected image
            </Button>
          </Modal.Footer>
        </Modal>
      )}
      {photoDishId && imageToDelete && (
        <Modal
          show
          centered
          className="mh-staff-menu-photo-confirm"
          backdropClassName="mh-staff-menu-photo-confirm-backdrop"
          backdrop={uploading ? "static" : true}
          keyboard={!uploading}
          onHide={
            uploading
              ? undefined
              : () => {
                  setImageToDelete("");
                  setImageError("");
                }
          }
          aria-labelledby={`${titleId}-remove-library-photo`}
        >
          <Modal.Header
            closeButton={!uploading}
            className="position-relative z-3"
          >
            <Modal.Title id={`${titleId}-remove-library-photo`}>
              Remove photo from library?
            </Modal.Title>
            <ModalActionError message={imageError} />
          </Modal.Header>

          <Modal.Body>
            <p className="fw-semibold">{photosById.get(imageToDelete)?.name}</p>
            <p className="mb-0">Saved menus using this photo will keep it.</p>
          </Modal.Body>

          <Modal.Footer>
            <Button
              type="button"
              variant="outline-secondary"
              disabled={uploading}
              onClick={() => {
                setImageToDelete("");
                setImageError("");
              }}
            >
              Keep photo
            </Button>
            <Button
              type="button"
              variant="danger"
              disabled={uploading}
              onClick={() => void deleteImage()}
            >
              {uploading ? "Removing…" : "Remove from library"}
            </Button>
          </Modal.Footer>
        </Modal>
      )}
    </>
  );
}
