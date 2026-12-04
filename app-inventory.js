function renderAll() {
  renderSummary();
  renderCategoryList();
  renderInventory();
  renderChart();
  renderSelects();
  renderMovements();
  renderPurchaseItems();
}

function renderSummary() {
  const productCount = byId("summary-products");
  if (!productCount) return;
  const alertCount = state.ingredients.filter(function (item) { return stockInfo(item).status !== "healthy"; }).length;
  const expiringCount = state.ingredients.filter(function (item) {
    const expiry = nearestExpiry(item.id);
    return expiry && expiry.days <= 7;
  }).length;
  productCount.textContent = state.ingredients.length;
  byId("summary-healthy").textContent = state.ingredients.length - alertCount;
  byId("summary-warnings").textContent = alertCount;
  byId("summary-expiring").textContent = expiringCount;
  const banner = byId("priority-banner");
  if (banner) {
    const bannerText = byId("priority-banner-text");
    const bannerLabel = byId("priority-banner-label");
    banner.classList.toggle("is-clear", alertCount === 0 && expiringCount === 0);
    if (alertCount > 0) {
      bannerLabel.textContent = "ACCIONES REQUERIDAS";
      bannerText.textContent = alertCount + (alertCount === 1 ? " producto necesita reposición" : " productos necesitan reposición") +
        (expiringCount > 0 ? " y " + expiringCount + (expiringCount === 1 ? " caduca pronto." : " caducan pronto.") : ".");
      banner.className = "priority-banner";
    } else if (expiringCount > 0) {
      bannerLabel.textContent = "CADUCIDAD PRÓXIMA";
      bannerText.textContent = expiringCount + (expiringCount === 1 ? " producto caduca en los próximos 7 días." : " productos caducan en los próximos 7 días.");
      banner.className = "priority-banner";
    } else {
      bannerLabel.textContent = "INVENTARIO SALUDABLE";
      bannerText.textContent = "No hay productos con alertas de stock o caducidad.";
      banner.className = "priority-banner is-clear";
    }
  }
}

function renderCategoryList() {
  const container = byId("category-list");
  if (!container) return;
  const counts = Object.keys(CATEGORY_LABELS).map(function (key) {
    return { label: CATEGORY_LABELS[key], count: state.ingredients.filter(function (item) { return item.category === key; }).length };
  });
  const max = Math.max(1, ...counts.map(function (entry) { return entry.count; }));
  container.innerHTML = counts.map(function (entry) {
    const percent = Math.round((entry.count / max) * 100);
    const bucket = Math.min(100, Math.round(percent / 10) * 10);
    return '<div class="category-row"><span>' + entry.label + '</span><div class="category-track"><div class="category-fill width-' + bucket + '"></div></div><span class="category-count">' + entry.count + '</span></div>';
  }).join("");
}

function renderInventory() {
  const body = byId("inventory-body");
  if (!body) return;
  const search = byId("inventory-search");
  const filter = byId("category-filter");
  const statusFilter = byId("status-filter");
  const query = search ? search.value.trim().toLocaleLowerCase("es") : "";
  const category = filter ? filter.value : "";
  const status = statusFilter ? statusFilter.value : "";
  const filtered = state.ingredients.filter(function (item) {
    const searchableText = [item.name, item.supplier_name].filter(Boolean).join(" ").toLocaleLowerCase("es");
    const stockStatus = stockInfo(item).status;
    const expiry = nearestExpiry(item.id);
    const statusMatches = !status ||
      (status === "atencion" && stockStatus !== "healthy") ||
      (status === "caducidad" && expiry && expiry.days <= 7) ||
      (status === "saludable" && stockStatus === "healthy");
    return searchableText.includes(query) && (!category || category === item.category) && statusMatches;
  });
  const empty = byId("inventory-empty");
  if (empty) empty.classList.toggle("hidden", state.ingredients.length > 0);
  if (!filtered.length) {
    body.innerHTML = '<tr><td colspan="5" class="empty-note">No hay productos que coincidan con la búsqueda.</td></tr>';
    return;
  }
  body.innerHTML = filtered.map(function (item) {
    const info = stockInfo(item);
    const expiry = nearestExpiry(item.id);
    const progress = Math.max(0, Math.min(100, info.percent));
    const progressBucket = Math.min(100, Math.round(progress / 10) * 10);
    const expiryLabel = expiry ? formatDate(expiry.date) : "Sin registrar";
    const expiryClass = expiry && expiry.days <= 7 ? "expiry-dot" : "";
    let expiryText = expiryLabel;
    if (expiry) {
      if (expiry.days < 0) expiryText = "Vencido · " + expiryLabel;
      else if (expiry.days === 0) expiryText = "Caduca hoy · " + expiryLabel;
      else if (expiry.days === 1) expiryText = "Caduca mañana · " + expiryLabel;
      else if (expiry.days <= 7) expiryText = "Caduca en " + expiry.days + " días · " + expiryLabel;
    }
    const supplier = item.supplier_name
      ? '<small class="product-supplier-name">Proveedor: ' + escapeHtml(item.supplier_name) + '</small>'
      : "";
    return '<tr><td><div class="product-name"><span class="product-avatar">' + (CATEGORY_EMOJI[item.category] || "🍽️") + '</span><span class="product-name-details"><span>' + escapeHtml(item.name) + '</span>' + supplier + '</span></div></td>' +
      '<td><span class="category-pill">' + escapeHtml(CATEGORY_LABELS[item.category] || "Otros") + '</span></td>' +
      '<td><strong>' + formatQuantity(item.on_hand) + '</strong> ' + escapeHtml(item.unit) + '</td>' +
      '<td><div class="stock-level"><div class="stock-track"><div class="stock-fill stock-' + info.status + ' width-' + progressBucket + '"></div></div><span class="stock-text stock-' + info.status + '">' + info.label + ' · ' + Math.round(info.percent) + '%</span></div></td>' +
      '<td><div class="expiry-cell ' + (expiry ? "" : "expiry-muted") + '">' + (expiryClass ? '<span class="' + expiryClass + '" aria-label="Estado de caducidad"></span>' : "") + '<span>' + escapeHtml(expiryText) + '</span></div></td></tr>';
  }).join("");
}

function renderChart() {
  const canvas = byId("alerts-chart");
  if (!canvas || !window.Chart) return;
  const alerts = state.ingredients.filter(function (item) { return stockInfo(item).status !== "healthy"; })
    .sort(function (a, b) {
      return stockInfo(a).percent / Number(a.critical_percent || 1) - stockInfo(b).percent / Number(b.critical_percent || 1);
    }).slice(0, 5);
  const darkMode = state.theme === "dark";
  byId("chart-empty").classList.toggle("hidden", alerts.length > 0);
  if (state.chart) state.chart.destroy();
  state.chart = new window.Chart(canvas, {
    type: "bar",
    data: {
      labels: alerts.map(function (item) { return item.name; }),
      datasets: [{
        data: alerts.map(function (item) { return Math.min(100, Math.round(stockInfo(item).percent)); }),
        backgroundColor: alerts.map(function (item) { return stockInfo(item).status === "critical" ? "#c64b3c" : "#e2a13f"; }),
        borderRadius: 5,
        barThickness: 18
      }]
    },
    options: {
      indexAxis: "y",
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: { callbacks: { label: function (context) { return context.raw + "% del stock ideal"; } } }
      },
      scales: {
        x: { min: 0, max: 100, grid: { color: darkMode ? "#403832" : "#f1ece7" }, ticks: { callback: function (value) { return value + "%"; }, color: darkMode ? "#b6a99e" : "#9b9088", font: { size: 9 } } },
        y: { grid: { display: false }, ticks: { color: darkMode ? "#ddd0c5" : "#685d55", font: { size: 10 } } }
      },
      layout: { padding: { right: 24 } },
      animation: { duration: 500 }
    },
    plugins: [{
      id: "stock-values",
      afterDatasetsDraw: function (chart) {
        const context = chart.ctx;
        context.save();
        context.fillStyle = darkMode ? "#e7ddd4" : "#4d433d";
        context.font = "600 10px DM Sans, sans-serif";
        context.textAlign = "left";
        context.textBaseline = "middle";
        chart.getDatasetMeta(0).data.forEach(function (bar, index) {
          context.fillText(chart.data.datasets[0].data[index] + "%", bar.x + 8, bar.y);
        });
        context.restore();
      }
    }]
  });
}

function optionMarkup(value, label) {
  return '<option value="' + escapeHtml(value) + '">' + escapeHtml(label) + '</option>';
}

function renderSelects() {
  const categoryFilter = byId("category-filter");
  if (categoryFilter) {
    const selectedCategory = categoryFilter.value;
    categoryFilter.innerHTML = optionMarkup("", "Todas las categorías") + Object.keys(CATEGORY_LABELS).map(function (key) {
      return optionMarkup(key, CATEGORY_LABELS[key]);
    }).join("");
    categoryFilter.value = selectedCategory;
  }
  ["stock-product"].forEach(function (id) {
    const select = byId(id);
    if (!select) return;
    select.innerHTML = optionMarkup("", "Selecciona un producto") + state.ingredients.map(function (item) {
      return optionMarkup(item.id, item.name + " (" + item.unit + ")");
    }).join("");
  });
  const recipeDish = byId("recipe-dish");
  if (recipeDish) {
    const selectedDishId = recipeDish.value;
    recipeDish.innerHTML = optionMarkup("", "Selecciona un platillo") + state.dishes.map(function (dish) {
      return optionMarkup(dish.id, dish.name);
    }).join("");
    recipeDish.value = state.dishes.some(function (dish) { return dish.id === selectedDishId; }) ? selectedDishId : "";
    if (state.recipeEditorDishId !== recipeDish.value) populateRecipeEditor(recipeDish.value);
    else refreshRecipeIngredientSelects();
  }
  const purchaseDish = byId("purchase-dish");
  if (purchaseDish) {
    purchaseDish.innerHTML = optionMarkup("", "Selecciona un platillo") + state.dishes.map(function (dish) {
      const hasPrices = Number(dish.sale_price_ves) > 0 && Number(dish.sale_price_usd) > 0;
      const priceLabel = hasPrices
        ? " · " + formatCurrency(dish.sale_price_ves, "VES") + " / " + formatCurrency(dish.sale_price_usd, "USD")
        : " · Precio sin configurar";
      return optionMarkup(dish.id, dish.name + priceLabel);
    }).join("");
  }
}

function recipeIngredientOptions(selectedId) {
  return optionMarkup("", "Selecciona un producto") + state.ingredients.map(function (item) {
    const selected = item.id === selectedId ? " selected" : "";
    return '<option value="' + escapeHtml(item.id) + '"' + selected + '>' +
      escapeHtml(item.name + " (" + item.unit + ")") + "</option>";
  }).join("");
}

function refreshRecipeIngredientSelects() {
  const container = byId("recipe-ingredient-rows");
  if (!container) return;
  container.querySelectorAll(".recipe-ingredient-select").forEach(function (select) {
    const selectedId = select.value;
    select.innerHTML = recipeIngredientOptions(selectedId);
    if (!state.ingredients.some(function (item) { return item.id === selectedId; })) select.value = "";
  });
}

function renderRecipeIngredientRows(items) {
  const container = byId("recipe-ingredient-rows");
  if (!container) return;
  const rows = items && items.length ? items : [{}];
  container.innerHTML = rows.map(function (item) {
    return '<div class="recipe-ingredient-row">' +
      '<label class="field">Producto<select class="recipe-ingredient-select" required>' +
      recipeIngredientOptions(item.ingredient_id) + '</select></label>' +
      '<label class="field">Cantidad por porción<input class="recipe-quantity-input" type="number" min="0.001" step="any" placeholder="Ej. 0.15" value="' +
      (item.quantity_per_serving ? escapeHtml(item.quantity_per_serving) : "") + '" required></label>' +
      '<button class="recipe-remove" type="button" aria-label="Quitar ingrediente">Quitar</button>' +
      '</div>';
  }).join("");
}

function populateRecipeEditor(dishId) {
  const dishSelect = byId("recipe-dish");
  const dish = state.dishes.find(function (item) { return item.id === dishId; });
  state.recipeEditorDishId = dishId;
  byId("recipe-price-ves").value = dish && dish.sale_price_ves ? dish.sale_price_ves : "";
  byId("recipe-price-usd").value = dish && dish.sale_price_usd ? dish.sale_price_usd : "";
  if (dishSelect && dishSelect.value !== dishId) dishSelect.value = dishId;
  const ingredients = dish
    ? state.recipes.filter(function (item) { return item.dish_id === dish.id; }).map(function (item) {
      return { ingredient_id: item.ingredient_id, quantity_per_serving: item.quantity_per_serving };
    })
    : [];
  renderRecipeIngredientRows(ingredients);
}

