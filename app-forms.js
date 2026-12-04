function showFormMessage(formId, text, kind) {
  const message = byId(formId + "-message");
  if (!message) {
    showMessage(text, kind);
    return;
  }
  message.textContent = text;
  message.className = "form-status notice " + (kind || "");
  message.classList.remove("hidden");
}

function bindDialogLifecycle(dialogId, openButtonId, closeButtonId) {
  const dialog = byId(dialogId);
  const openButton = byId(openButtonId);
  const closeButton = byId(closeButtonId);
  if (!dialog || !openButton || !closeButton) return;
  const form = dialog.querySelector("form");

  function closeWithGuard() {
    if (form && form.dataset.dirty === "true") {
      if (!window.confirm("Hay cambios sin guardar. ¿Deseas cerrar esta ventana?")) return;
    }
    dialog.close();
  }

  openButton.addEventListener("click", function () {
    if (form) {
      form.dataset.dirty = "false";
      if (!form.dataset.lifecycleBound) {
        form.querySelectorAll("input, select").forEach(function (field) {
          field.addEventListener("input", function () { form.dataset.dirty = "true"; });
          field.addEventListener("change", function () { form.dataset.dirty = "true"; });
        });
        form.dataset.lifecycleBound = "true";
      }
    }
    const message = dialog.querySelector(".form-status");
    if (message) message.classList.add("hidden");
    dialog.showModal();
  });
  closeButton.addEventListener("click", closeWithGuard);
  dialog.addEventListener("cancel", function (event) {
    event.preventDefault();
    closeWithGuard();
  });
  dialog.addEventListener("click", function (event) {
    if (event.target === dialog) closeWithGuard();
  });
}

function bindForm(formId, action) {
  const form = byId(formId);
  if (!form) return;
  const button = form.querySelector('button[type="submit"]');
  const originalButtonText = button.textContent;
  form.addEventListener("submit", async function (event) {
    event.preventDefault();
    let confirmation = "Confirma que deseas guardar esta operación.";
    if (formId === "stock-form") {
      const product = byId("stock-product").selectedOptions[0];
      confirmation = "¿Reponer " + (byId("stock-quantity").value || "0") + " unidades de " +
        (product ? product.text : "este producto") + " por " + (byId("stock-amount").value || "0") +
        " " + (byId("stock-currency").value || "") + "?";
    } else if (formId === "purchase-form") {
      confirmation = "¿Registrar la compra por " + (byId("purchase-amount").value || "0") +
        " " + (byId("purchase-currency").value || "") + " y descontar sus ingredientes?";
    } else if (formId === "product-form") {
      confirmation = "¿Agregar el producto " + (byId("product-name").value.trim() || "nuevo") +
        " al inventario?";
    }
    if (!window.confirm(confirmation)) return;
    button.disabled = true;
    button.textContent = "Guardando...";
    try {
      const successMessage = await action();
      form.reset();
      form.dataset.dirty = "false";
      const dialog = form.closest("dialog");
      if (dialog && dialog.open) {
        dialog.close();
        showMessage(successMessage || "Guardado correctamente.", "success", false);
      } else {
        showFormMessage(formId, successMessage || "Guardado correctamente.", "success");
      }
      try {
        await loadData();
      } catch (error) {
        const refreshError = "El cambio se guardó, pero no se pudo actualizar la lista: " + error.message;
        if (dialog) showMessage(refreshError, "error", false);
        else showFormMessage(formId, refreshError, "error");
      }
    } catch (error) {
      const details = error.message || "No se pudo completar la operación.";
      let message = details;
      if (error.code === "PGRST202" || /could not find the function/i.test(details)) {
        if (formId === "product-form") {
          message = "Supabase no encuentra la función para agregar productos. Ejecuta sql/06-funcion-nuevo-producto.sql y vuelve a cargar la página.";
        } else if (formId === "stock-form") {
          message = "Supabase no encuentra la función de reposición con costos. Ejecuta sql/08-egresos-reposicion.sql y vuelve a cargar la página.";
        } else if (formId === "purchase-form") {
          message = "Supabase no encuentra la función para registrar compras. Ejecuta sql/07-compras-clientes.sql y vuelve a cargar la página.";
        } else if (formId === "recipe-form") {
          message = "Supabase no encuentra la función para guardar recetas y precios. Ejecuta sql/09-recetas-y-precios.sql y vuelve a cargar la página.";
        }
      }
      showFormMessage(formId, message, "error");
    } finally {
      button.disabled = false;
      button.textContent = originalButtonText;
    }
  });
}

function bindRestockDialog() {
  const dialog = byId("restock-dialog");
  const openButton = byId("open-restock-dialog");
  const closeButton = byId("close-restock-dialog");
  if (!dialog || !openButton || !closeButton) return;
  bindDialogLifecycle("restock-dialog", "open-restock-dialog", "close-restock-dialog");
  openButton.addEventListener("click", function () {
    const message = byId("stock-form-message");
    if (message) message.classList.add("hidden");
    updateStockPreview();
  });
  byId("stock-product").addEventListener("change", updateStockPreview);
  byId("stock-quantity").addEventListener("input", updateStockPreview);
  dialog.addEventListener("close", function () {
    const form = byId("stock-form");
    if (form) form.dataset.dirty = "false";
  });
}

function bindProductDialog() {
  const dialog = byId("product-dialog");
  const openButton = byId("open-product-dialog");
  const closeButton = byId("close-product-dialog");
  if (!dialog || !openButton || !closeButton) return;
  bindDialogLifecycle("product-dialog", "open-product-dialog", "close-product-dialog");
  openButton.addEventListener("click", function () {
    const message = byId("product-form-message");
    if (message) message.classList.add("hidden");
  });
  dialog.addEventListener("close", function () {
    const form = byId("product-form");
    if (form) form.dataset.dirty = "false";
  });
}

function bindRecipeEditor() {
  const dishSelect = byId("recipe-dish");
  const ingredientRows = byId("recipe-ingredient-rows");
  if (!dishSelect || !ingredientRows) return;

  dishSelect.addEventListener("change", function () {
    populateRecipeEditor(dishSelect.value);
  });
  byId("add-recipe-ingredient").addEventListener("click", function () {
    const currentRows = Array.from(ingredientRows.querySelectorAll(".recipe-ingredient-row")).map(function (row) {
      return {
        ingredient_id: row.querySelector(".recipe-ingredient-select").value,
        quantity_per_serving: row.querySelector(".recipe-quantity-input").value
      };
    });
    currentRows.push({});
    renderRecipeIngredientRows(currentRows);
  });
  ingredientRows.addEventListener("click", function (event) {
    const removeButton = event.target.closest(".recipe-remove");
    if (!removeButton) return;
    removeButton.closest(".recipe-ingredient-row").remove();
    if (!ingredientRows.querySelector(".recipe-ingredient-row")) renderRecipeIngredientRows([]);
  });
}

function bindPurchaseDialog() {
  const dialog = byId("purchase-dialog");
  const openButton = byId("open-purchase-dialog");
  const closeButton = byId("close-purchase-dialog");
  if (!dialog || !openButton || !closeButton) return;
  bindDialogLifecycle("purchase-dialog", "open-purchase-dialog", "close-purchase-dialog");
  openButton.addEventListener("click", function () {
    const message = byId("purchase-form-message");
    if (message) message.classList.add("hidden");
    renderPurchaseItems();
    updatePurchaseAmount();
    updatePurchasePreview();
  });
  dialog.addEventListener("close", function () {
    const form = byId("purchase-form");
    if (form) form.dataset.dirty = "false";
  });

  byId("purchase-currency").addEventListener("change", function () {
    renderPurchaseItems();
    updatePurchaseAmount();
  });
  byId("purchase-amount").addEventListener("input", updatePurchasePreview);
  byId("add-purchase-item").addEventListener("click", function () {
    const dishId = byId("purchase-dish").value;
    const servings = Number(byId("purchase-servings").value);
    if (!dishId) {
      showFormMessage("purchase-form", "Selecciona un platillo para agregarlo a la compra.", "error");
      return;
    }
    if (!Number.isInteger(servings) || servings < 1) {
      showFormMessage("purchase-form", "La cantidad de porciones debe ser un número entero mayor que cero.", "error");
      return;
    }
    const existing = state.purchaseItems.find(function (item) { return item.dishId === dishId; });
    if (existing) existing.servings += servings;
    else state.purchaseItems.push({ dishId: dishId, servings: servings });
    byId("purchase-dish").value = "";
    byId("purchase-servings").value = "1";
    const message = byId("purchase-form-message");
    if (message) message.classList.add("hidden");
    renderPurchaseItems();
    updatePurchaseAmount();
  });

  byId("purchase-items").addEventListener("click", function (event) {
    const removeButton = event.target.closest("[data-remove-purchase-item]");
    if (!removeButton) return;
    state.purchaseItems = state.purchaseItems.filter(function (item) {
      return item.dishId !== removeButton.getAttribute("data-remove-purchase-item");
    });
    renderPurchaseItems();
    updatePurchaseAmount();
  });
  byId("purchase-items").addEventListener("change", function (event) {
    const input = event.target.closest("[data-edit-purchase-item]");
    if (!input) return;
    const servings = Number(input.value);
    if (!Number.isInteger(servings) || servings < 1) {
      showFormMessage("purchase-form", "La cantidad de porciones debe ser un número entero mayor que cero.", "error");
      input.value = "1";
      return;
    }
    const item = state.purchaseItems.find(function (entry) {
      return entry.dishId === input.getAttribute("data-edit-purchase-item");
    });
    if (item) item.servings = servings;
    renderPurchaseItems();
    updatePurchaseAmount();
  });
}

