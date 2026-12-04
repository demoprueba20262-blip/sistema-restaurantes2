function renderPurchaseItems() {
  const container = byId("purchase-items");
  if (!container) return;
  if (!state.purchaseItems.length) {
    container.innerHTML = '<p class="empty-note">Aún no agregas platillos.</p>';
    return;
  }
  const currency = byId("purchase-currency").value;
  container.innerHTML = state.purchaseItems.map(function (item) {
    const dish = state.dishes.find(function (entry) { return entry.id === item.dishId; });
    const unitPrice = dish ? Number(currency === "USD" ? dish.sale_price_usd : dish.sale_price_ves) : 0;
    const lineTotal = unitPrice > 0 ? formatCurrency(unitPrice * item.servings, currency) : "Precio pendiente";
    return '<div class="purchase-item"><span class="purchase-item-name">' + escapeHtml(dish ? dish.name : "Platillo") + '</span>' +
      '<span class="purchase-item-quantity"><label>Porciones <input class="purchase-servings-input" type="number" min="1" step="1" value="' + item.servings + '" data-edit-purchase-item="' + escapeHtml(item.dishId) + '" aria-label="Porciones de ' + escapeHtml(dish ? dish.name : "platillo") + '"></label><span>' + escapeHtml(lineTotal) + '</span></span>' +
      '<button class="purchase-remove" type="button" data-remove-purchase-item="' + escapeHtml(item.dishId) + '" aria-label="Quitar platillo">Quitar</button></div>';
  }).join("");
  updatePurchasePreview();
}

function updatePurchasePreview() {
  const preview = byId("purchase-preview");
  if (!preview) return;
  if (!state.purchaseItems.length) {
    preview.textContent = "Agrega platillos para revisar el impacto de la compra.";
    preview.className = "operation-preview field-wide";
    return;
  }
  const currency = byId("purchase-currency").value;
  let servings = 0;
  let dishNames = [];
  const requiredIngredients = {};
  state.purchaseItems.forEach(function (item) {
    servings += item.servings;
    const dish = state.dishes.find(function (entry) { return entry.id === item.dishId; });
    if (dish) dishNames.push(dish.name + " × " + item.servings);
    state.recipes.filter(function (recipe) { return recipe.dish_id === item.dishId; }).forEach(function (recipe) {
      requiredIngredients[recipe.ingredient_id] = (requiredIngredients[recipe.ingredient_id] || 0) +
        Number(recipe.quantity_per_serving) * item.servings;
    });
  });
  const amount = byId("purchase-amount").value;
  const shortages = Object.keys(requiredIngredients).map(function (ingredientId) {
    const ingredient = state.ingredients.find(function (item) { return item.id === ingredientId; });
    return ingredient && requiredIngredients[ingredientId] > Number(ingredient.on_hand)
      ? ingredient.name
      : null;
  }).filter(Boolean);
  preview.className = "operation-preview field-wide is-ready";
  preview.textContent = "Resumen: " + dishNames.join(", ") + ". " + servings +
    (servings === 1 ? " porción. " : " porciones. ") +
    (amount ? "Total: " + amount + " " + currency + "." : "Precio pendiente.") +
    (shortages.length ? " Stock insuficiente: " + shortages.join(", ") + "." : " Las existencias alcanzan para esta venta.");
}

function updatePurchaseAmount() {
  const amountInput = byId("purchase-amount");
  const currency = byId("purchase-currency");
  if (!amountInput || !currency) return;
  if (!state.purchaseItems.length) {
    amountInput.value = "";
    return;
  }
  const priceKey = currency.value === "USD" ? "sale_price_usd" : "sale_price_ves";
  let total = 0;
  for (const item of state.purchaseItems) {
    const dish = state.dishes.find(function (entry) { return entry.id === item.dishId; });
    const price = dish ? Number(dish[priceKey]) : 0;
    if (!price || price <= 0) {
      amountInput.value = "";
      return;
    }
    total += price * item.servings;
  }
  amountInput.value = total.toFixed(2);
  updatePurchasePreview();
}

function updateStockPreview() {
  const preview = byId("stock-preview");
  const select = byId("stock-product");
  const quantityInput = byId("stock-quantity");
  if (!preview || !select || !quantityInput) return;
  const ingredient = state.ingredients.find(function (item) { return item.id === select.value; });
  const quantity = Number(quantityInput.value);
  if (!ingredient || !Number.isFinite(quantity) || quantity <= 0) {
    preview.textContent = "Selecciona un producto y una cantidad para ver el impacto.";
    preview.className = "operation-preview field-wide";
    return;
  }
  const finalQuantity = Number(ingredient.on_hand) + quantity;
  const ideal = Number(ingredient.target_quantity);
  const remaining = Math.max(0, ideal - finalQuantity);
  preview.className = "operation-preview field-wide is-ready";
  preview.textContent = "Resumen: " + ingredient.name + " pasará de " +
    formatQuantity(ingredient.on_hand) + " " + ingredient.unit + " a " +
    formatQuantity(finalQuantity) + " " + ingredient.unit +
    (remaining > 0 ? ". Aún faltarán " + formatQuantity(remaining) + " " + ingredient.unit + " para el stock ideal." : ". Alcanzará o superará el stock ideal.");
}

function renderMovements() {
  const body = byId("movements-body");
  if (!body) return;
  if (!state.movements.length) {
    body.innerHTML = '<tr><td colspan="5" class="empty-note">Aún no hay movimientos registrados.</td></tr>';
    return;
  }
  body.innerHTML = state.movements.map(function (movement) {
    const isSale = movement.movement_type === "sale";
    const date = new Date(movement.created_at).toLocaleString("es", { dateStyle: "medium", timeStyle: "short" });
    const quantityClass = isSale ? "movement-quantity movement-quantity-sale" : "movement-quantity movement-quantity-entry";
    return '<tr><td data-label="Tipo"><span class="movement-tag ' + (isSale ? "sale" : "") + '">' + (isSale ? "Venta" : "Compra") + '</span></td>' +
      '<td data-label="Producto">' + escapeHtml(movement.ingredients ? movement.ingredients.name : "Producto") + '</td>' +
      '<td data-label="Cantidad"><span class="' + quantityClass + '">' + (isSale ? "−" : "+") + formatQuantity(Math.abs(movement.quantity)) + ' ' + escapeHtml(movement.ingredients ? movement.ingredients.unit : "") + '</span></td>' +
      '<td data-label="Detalle">' + escapeHtml(movement.notes || "—") + '</td><td data-label="Fecha">' + escapeHtml(date) + '</td></tr>';
  }).join("");
}

