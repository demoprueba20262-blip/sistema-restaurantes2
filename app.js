(function () {
  const config = window.SUPABASE_CONFIG || {};
  const CATEGORY_LABELS = {
    vegetales: "Vegetales",
    lacteos: "Lácteos",
    carnes: "Carnes y proteínas",
    granos: "Granos y cereales",
    condimentos: "Condimentos",
    otros: "Otros"
  };
  const CATEGORY_EMOJI = {
    vegetales: "🥬",
    lacteos: "🧀",
    carnes: "🥩",
    granos: "🌾",
    condimentos: "🫙",
    otros: "🍽️"
  };
  const state = { client: null, user: null, ingredients: [], dishes: [], recipes: [], lots: [], movements: [], chart: null, theme: "light", purchaseItems: [], customerPurchases: [], inventoryExpenses: [], financeCharts: {}, recipeEditorDishId: null };
  const byId = function (id) { return document.getElementById(id); };

  function applyTheme(theme) {
    state.theme = theme === "dark" ? "dark" : "light";
    document.documentElement.dataset.theme = state.theme;
    const button = byId("theme-toggle");
    const icon = byId("theme-icon");
    const label = byId("theme-label");
    const nextMode = state.theme === "dark" ? "claro" : "oscuro";
    if (button) {
      button.setAttribute("aria-label", "Cambiar al modo " + nextMode);
      button.title = "Cambiar al modo " + nextMode;
    }
    if (icon) icon.textContent = state.theme === "dark" ? "☀" : "☾";
    if (label) label.textContent = state.theme === "dark" ? "Claro" : "Oscuro";
    if (byId("alerts-chart") && window.Chart) renderChart();
    if (byId("finance-income-ves") && window.Chart) renderFinance();
  }

  function bindThemeToggle() {
    const button = byId("theme-toggle");
    if (!button) return;
    button.addEventListener("click", async function () {
      const nextTheme = state.theme === "dark" ? "light" : "dark";
      applyTheme(nextTheme);
      button.disabled = true;
      try {
        const result = await state.client.from("user_preferences").upsert({
          user_id: state.user.id,
          theme: nextTheme
        }, { onConflict: "user_id" });
        if (result.error) throw result.error;
        showMessage("Preferencia de apariencia guardada en tu cuenta.", "success");
      } catch (error) {
        showMessage("El tema cambió, pero no se pudo guardar en Supabase. Ejecuta sql/05-preferencias-tema.sql. " + error.message, "error");
      } finally {
        button.disabled = false;
      }
    });
  }

  function bindSidebarToggle() {
    const button = byId("sidebar-toggle");
    if (!button) return;
    const icon = byId("sidebar-toggle-icon");
    function updateControl() {
      const collapsed = document.body.classList.contains("sidebar-collapsed");
      button.setAttribute("aria-expanded", String(!collapsed));
      button.setAttribute("aria-label", collapsed ? "Expandir menú" : "Contraer menú");
      button.title = collapsed ? "Expandir menú" : "Contraer menú";
      if (icon) icon.textContent = collapsed ? "›" : "‹";
    }
    button.addEventListener("click", function () {
      document.body.classList.toggle("sidebar-collapsed");
      updateControl();
    });
    updateControl();
  }

  function bindAccountMenu() {
    const wrapper = byId("account-menu-wrapper");
    const toggle = byId("account-menu-toggle");
    const menu = byId("account-menu");
    const closeButton = byId("close-account-menu");
    if (!wrapper || !toggle || !menu || !closeButton) return;

    function closeMenu(restoreFocus) {
      menu.classList.add("hidden");
      toggle.setAttribute("aria-expanded", "false");
      if (restoreFocus) toggle.focus();
    }

    toggle.addEventListener("click", function () {
      const isOpening = menu.classList.contains("hidden");
      menu.classList.toggle("hidden", !isOpening);
      toggle.setAttribute("aria-expanded", String(isOpening));
      if (isOpening) {
        const firstAction = menu.querySelector("button");
        if (firstAction) window.setTimeout(function () { firstAction.focus(); }, 0);
      }
    });
    closeButton.addEventListener("click", function () { closeMenu(true); });
    document.addEventListener("click", function (event) {
      if (!wrapper.contains(event.target)) closeMenu(false);
    });
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && !menu.classList.contains("hidden")) closeMenu(true);
      if (event.key === "Tab" && !menu.classList.contains("hidden")) {
        const controls = Array.from(menu.querySelectorAll("button:not([disabled]), a[href]"));
        if (!controls.length) return;
        const first = controls[0];
        const last = controls[controls.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        }
        if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    });
  }

  async function updateBcvRate() {
    const value = byId("bcv-rate-value");
    const updated = byId("bcv-rate-updated");
    const badge = document.querySelector(".bcv-rate");
    if (!value || !updated || !badge) return;
    try {
      const response = await fetch("https://ve.dolarapi.com/v1/dolares/oficial", { cache: "no-store" });
      if (!response.ok) throw new Error("La fuente de la tasa BCV no respondió.");
      const data = await response.json();
      const rate = Number(data.promedio || data.venta);
      if (!Number.isFinite(rate) || rate <= 0) throw new Error("La fuente devolvió una tasa inválida.");
      value.textContent = new Intl.NumberFormat("es-VE", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
      }).format(rate);
      value.textContent = "Bs. " + value.textContent;
      const publishedAt = data.fechaActualizacion ? new Date(data.fechaActualizacion) : new Date();
      const publishedLabel = Number.isNaN(publishedAt.getTime())
        ? "Dato oficial"
        : "Actualizada " + publishedAt.toLocaleDateString("es-VE", { day: "numeric", month: "short" });
      updated.textContent = publishedLabel;
      badge.title = "1 USD = " + value.textContent + " · " +
        (Number.isNaN(publishedAt.getTime()) ? "Fuente oficial" : "Publicada " + publishedAt.toLocaleString("es-VE"));
      badge.classList.remove("is-error", "is-stale");
    } catch (error) {
      badge.classList.add("is-stale");
      updated.textContent = value.textContent === "Consultando..." ? "No disponible" : "Sin actualizar";
      badge.title = error.message + " Se volverá a consultar automáticamente.";
      if (value.textContent === "Consultando...") {
        value.textContent = "No disponible";
        badge.classList.add("is-error");
      }
    }
  }

  function showMessage(text, kind, shouldScroll) {
    const el = byId("app-message");
    if (!el) return;
    el.textContent = text;
    el.className = "notice " + (kind || "");
    el.classList.remove("hidden");
    if (shouldScroll !== false) el.scrollIntoView({ behavior: "smooth", block: "nearest" });
    window.setTimeout(function () { el.classList.add("hidden"); }, 7000);
  }

  function escapeHtml(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (char) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char];
    });
  }

  function formatQuantity(value) {
    return new Intl.NumberFormat("es", { maximumFractionDigits: 3 }).format(Number(value) || 0);
  }

  function formatCurrency(value, currency) {
    return new Intl.NumberFormat("es-VE", { style: "currency", currency: currency }).format(Number(value));
  }

  function formatDate(value) {
    if (!value) return "Sin registrar";
    return new Date(value + "T00:00:00").toLocaleDateString("es", { day: "numeric", month: "short", year: "numeric" });
  }

  function stockInfo(item) {
    const percent = item.target_quantity > 0
      ? Math.max(0, Math.min(100, (Number(item.on_hand) / Number(item.target_quantity)) * 100))
      : 0;
    let status = "healthy";
    let label = "Saludable";
    if (percent <= Number(item.critical_percent)) {
      status = "critical";
      label = "Crítico";
    } else if (percent <= Number(item.warning_percent)) {
      status = "warning";
      label = "Observar";
    }
    return { percent: percent, status: status, label: label };
  }

  function nearestExpiry(ingredientId) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return state.lots.filter(function (lot) {
      return lot.ingredient_id === ingredientId && Number(lot.quantity_remaining) > 0 && lot.expires_at;
    }).sort(function (a, b) { return a.expires_at.localeCompare(b.expires_at); }).map(function (lot) {
      const expiry = new Date(lot.expires_at + "T00:00:00");
      return { date: lot.expires_at, days: Math.ceil((expiry - today) / 86400000) };
    })[0] || null;
  }

  async function loadData() {
    const results = await Promise.all([
      state.client.from("ingredients").select("*").order("name"),
      state.client.from("dishes").select("*").order("name"),
      state.client.from("recipe_items").select("*, ingredients(name, unit), dishes(name)").order("created_at"),
      state.client.from("inventory_lots").select("ingredient_id, quantity_remaining, expires_at").gt("quantity_remaining", 0).order("expires_at"),
      state.client.from("inventory_movements").select("*, ingredients(name, unit)").order("created_at", { ascending: false }).limit(50)
    ]);
    const errorResult = results.find(function (result) { return result.error; });
    if (errorResult) throw errorResult.error;
    state.ingredients = results[0].data || [];
    state.dishes = results[1].data || [];
    state.recipes = results[2].data || [];
    state.lots = results[3].data || [];
    state.movements = results[4].data || [];
    renderAll();
  }

  async function loadFinanceData() {
    const from = new Date();
    from.setDate(1);
    from.setHours(0, 0, 0, 0);
    from.setMonth(from.getMonth() - 5);
    const results = await Promise.all([
      state.client.from("customer_purchases")
        .select("id, amount_paid, currency, payment_method, created_at, customer_purchase_items(servings, dishes(name))")
        .gte("created_at", from.toISOString())
        .order("created_at", { ascending: false }),
      state.client.from("inventory_expenses")
        .select("id, ingredient_id, quantity, amount_paid, currency, payment_method, created_at, ingredients(name, unit)")
        .gte("created_at", from.toISOString())
        .order("created_at", { ascending: false })
    ]);
    const failed = results.find(function (result) { return result.error; });
    if (failed) throw failed.error;
    state.customerPurchases = results[0].data || [];
    state.inventoryExpenses = results[1].data || [];
    renderFinance();
  }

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

  function financeMonthKey(date) {
    const parsed = new Date(date);
    return parsed.getFullYear() + "-" + String(parsed.getMonth() + 1).padStart(2, "0");
  }

  function formatMoney(value, currency) {
    return new Intl.NumberFormat("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(value) || 0) +
      (currency === "USD" ? " USD" : " Bs.");
  }

  function renderFinance() {
    if (!byId("finance-income-ves")) return;
    const currentMonth = financeMonthKey(new Date());
    const income = { VES: 0, USD: 0 };
    const expense = { VES: 0, USD: 0 };
    state.customerPurchases.forEach(function (item) {
      if (financeMonthKey(item.created_at) === currentMonth) income[item.currency] += Number(item.amount_paid) || 0;
    });
    state.inventoryExpenses.forEach(function (item) {
      if (financeMonthKey(item.created_at) === currentMonth) expense[item.currency] += Number(item.amount_paid) || 0;
    });

    byId("finance-income-ves").textContent = formatMoney(income.VES, "VES");
    byId("finance-expense-ves").textContent = formatMoney(expense.VES, "VES");
    byId("finance-balance-ves").textContent = formatMoney(income.VES - expense.VES, "VES");
    byId("finance-income-usd").textContent = formatMoney(income.USD, "USD");
    byId("finance-expense-usd").textContent = formatMoney(expense.USD, "USD");
    byId("finance-balance-usd").textContent = formatMoney(income.USD - expense.USD, "USD");

    renderFinanceChart("finance-ves-chart", "VES");
    renderFinanceChart("finance-usd-chart", "USD");
    renderFinanceTransactions();
  }

  function renderFinanceChart(canvasId, currency) {
    const canvas = byId(canvasId);
    if (!canvas || !window.Chart) return;
    const months = [];
    const firstMonth = new Date();
    firstMonth.setDate(1);
    firstMonth.setHours(0, 0, 0, 0);
    firstMonth.setMonth(firstMonth.getMonth() - 5);
    for (let index = 0; index < 6; index += 1) {
      const month = new Date(firstMonth.getFullYear(), firstMonth.getMonth() + index, 1);
      months.push({
        key: financeMonthKey(month),
        label: month.toLocaleDateString("es-VE", { month: "short" })
      });
    }
    const monthValues = function (records) {
      return months.map(function (month) {
        return records.reduce(function (total, item) {
          return item.currency === currency && financeMonthKey(item.created_at) === month.key
            ? total + (Number(item.amount_paid) || 0)
            : total;
        }, 0);
      });
    };
    const dark = state.theme === "dark";
    if (state.financeCharts[currency]) state.financeCharts[currency].destroy();
    state.financeCharts[currency] = new window.Chart(canvas, {
      type: "bar",
      data: {
        labels: months.map(function (month) { return month.label; }),
        datasets: [
          { label: "Ingresos", data: monthValues(state.customerPurchases), backgroundColor: dark ? "#75bb91" : "#438b67", borderRadius: 5, maxBarThickness: 26 },
          { label: "Egresos", data: monthValues(state.inventoryExpenses), backgroundColor: dark ? "#e17c68" : "#b84d3e", borderRadius: 5, maxBarThickness: 26 }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: { legend: { position: "bottom", labels: { color: dark ? "#d7c9be" : "#746961", usePointStyle: true, boxWidth: 8 } } },
        scales: {
          x: { grid: { display: false }, ticks: { color: dark ? "#b6a99e" : "#9b9088" } },
          y: { beginAtZero: true, grid: { color: dark ? "#403832" : "#f1ece7" }, ticks: { color: dark ? "#b6a99e" : "#9b9088" } }
        }
      }
    });
  }

  function renderFinanceTransactions() {
    const body = byId("finance-transactions-body");
    if (!body) return;
    const methodLabels = { efectivo: "Efectivo", tarjeta: "Tarjeta", transferencia: "Transferencia", pago_movil: "Pago móvil", otro: "Otro" };
    const purchases = state.customerPurchases.map(function (item) {
      const lines = item.customer_purchase_items || [];
      const detail = lines.map(function (line) {
        const dishName = line.dishes && line.dishes.name ? line.dishes.name : "Platillo";
        return escapeHtml(dishName) + " × " + formatQuantity(line.servings);
      }).join("<br>");
      return {
        type: "income",
        detail: detail || "Compra de cliente",
        amount: item.amount_paid,
        currency: item.currency,
        method: item.payment_method,
        createdAt: item.created_at
      };
    });
    const expenses = state.inventoryExpenses.map(function (item) {
      const ingredient = item.ingredients || {};
      return {
        type: "expense",
        detail: "Reposición: " + escapeHtml(ingredient.name || "Producto") + " · " +
          formatQuantity(item.quantity) + " " + escapeHtml(ingredient.unit || ""),
        amount: item.amount_paid,
        currency: item.currency,
        method: item.payment_method,
        createdAt: item.created_at
      };
    });
    const transactions = purchases.concat(expenses).sort(function (a, b) {
      return new Date(b.createdAt) - new Date(a.createdAt);
    }).slice(0, 30);
    if (!transactions.length) {
      body.innerHTML = '<tr><td colspan="6" class="empty-note">Aún no hay ingresos ni egresos registrados para los últimos seis meses.</td></tr>';
      return;
    }
    body.innerHTML = transactions.map(function (item) {
      const date = new Date(item.createdAt).toLocaleString("es-VE", { dateStyle: "medium", timeStyle: "short" });
      return '<tr><td><span class="movement-tag ' + (item.type === "expense" ? "sale" : "") + '">' +
        (item.type === "income" ? "Ingreso" : "Egreso") + '</span></td><td>' + item.detail +
        '</td><td><strong>' + formatQuantity(item.amount) + '</strong></td><td>' + escapeHtml(item.currency) +
        '</td><td>' + escapeHtml(methodLabels[item.method] || item.method) + '</td><td>' + escapeHtml(date) + '</td></tr>';
    }).join("");
  }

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

  async function start() {
    updateBcvRate();
    window.setInterval(updateBcvRate, 5 * 60 * 1000);
    if (!window.supabase || !config.url || !config.anonKey || config.url.indexOf("TU-PROYECTO") !== -1 || config.anonKey.indexOf("TU_CLAVE") !== -1) {
      showMessage("Configura la URL y la clave pública de Supabase en supabase-config.js. Ejecuta los SQL numerados en el orden indicado en README.md.", "error");
      return;
    }
    state.client = window.supabase.createClient(config.url, config.anonKey);
    const sessionResult = await state.client.auth.getSession();
    if (sessionResult.error) {
      showMessage(sessionResult.error.message, "error");
      return;
    }
    if (!sessionResult.data.session) {
      window.location.replace("login.html");
      return;
    }
    state.user = sessionResult.data.session.user;
    const accountEmail = state.user.email || "Cuenta";
    const accountInitial = accountEmail.charAt(0).toUpperCase();
    byId("user-email").textContent = accountEmail;
    byId("user-avatar").textContent = accountInitial;
    byId("account-menu-avatar").textContent = accountInitial;
    byId("account-name").textContent = accountEmail.split("@")[0] || "Cuenta";
    byId("today-label").textContent = new Date().toLocaleDateString("es", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
    bindSidebarToggle();
    bindAccountMenu();
    bindThemeToggle();
    const preferenceResult = await state.client.from("user_preferences").select("theme").eq("user_id", state.user.id).maybeSingle();
    if (preferenceResult.error) {
      applyTheme("light");
      showMessage("No se pudo cargar tu tema guardado. Ejecuta sql/05-preferencias-tema.sql para habilitar esta opción.", "error");
    } else {
      applyTheme(preferenceResult.data ? preferenceResult.data.theme : "light");
    }
    document.querySelectorAll("[data-nav]").forEach(function (link) {
      link.classList.toggle("active", link.getAttribute("data-nav") === document.body.getAttribute("data-page"));
    });
    try {
      await loadData();
    } catch (error) {
      showMessage("No se pudieron cargar los datos: " + error.message + " Revisa que hayas ejecutado los SQL en orden.", "error");
    }

    if (byId("inventory-search")) byId("inventory-search").addEventListener("input", renderInventory);
    if (byId("category-filter")) byId("category-filter").addEventListener("change", renderInventory);
    if (byId("status-filter")) {
      const requestedStatus = new URLSearchParams(window.location.search).get("estado");
      if (["atencion", "caducidad", "saludable"].includes(requestedStatus)) {
        byId("status-filter").value = requestedStatus;
        renderInventory();
      }
      byId("status-filter").addEventListener("change", renderInventory);
    }
    byId("signout-button").addEventListener("click", async function () {
      const result = await state.client.auth.signOut();
      if (result.error) showMessage(result.error.message, "error");
      else window.location.replace("login.html");
    });
    bindRestockDialog();
    bindProductDialog();
    bindRecipeEditor();
    bindPurchaseDialog();

    bindForm("product-form", async function () {
      const yellow = Number(byId("product-yellow").value);
      const red = Number(byId("product-red").value);
      const initialQuantity = Number(byId("product-initial-quantity").value);
      const expirationDate = byId("product-expiry").value || null;
      if (red >= yellow) throw new Error("El porcentaje rojo debe ser menor que el porcentaje amarillo.");
      if (initialQuantity < 0) throw new Error("La cantidad inicial no puede ser negativa.");
      if (expirationDate && initialQuantity <= 0) {
        throw new Error("Ingresa una cantidad inicial mayor que cero para guardar su fecha de caducidad.");
      }
      const result = await state.client.rpc("create_ingredient_with_stock", {
        p_name: byId("product-name").value.trim(),
        p_category: byId("product-category").value,
        p_unit: byId("product-unit").value.trim(),
        p_target_quantity: Number(byId("product-target").value),
        p_warning_percent: yellow,
        p_critical_percent: red,
        p_quantity: initialQuantity,
        p_expires_at: expirationDate,
        p_supplier_name: byId("product-supplier").value.trim() || null
      });
      if (result.error) throw result.error;
      return initialQuantity > 0
        ? "Producto agregado con su cantidad inicial y lote de inventario."
        : "Producto agregado. Puedes registrar existencias desde Movimientos.";
    });

    bindForm("stock-form", async function () {
      const result = await state.client.rpc("add_stock", {
        p_ingredient_id: byId("stock-product").value,
        p_quantity: Number(byId("stock-quantity").value),
        p_expires_at: byId("stock-expiry").value || null,
        p_amount_paid: Number(byId("stock-amount").value),
        p_currency: byId("stock-currency").value,
        p_payment_method: byId("stock-payment").value
      });
      if (result.error) throw result.error;
      return "Reposición registrada con su egreso y existencias actualizadas.";
    });

    bindForm("dish-form", async function () {
      const result = await state.client.from("dishes").insert({ name: byId("dish-name").value.trim() });
      if (result.error) throw result.error;
      return "Platillo creado. Ahora configura su receta y precios.";
    });

    bindForm("recipe-form", async function () {
      const dishId = byId("recipe-dish").value;
      if (!dishId) throw new Error("Selecciona un platillo.");
      const rows = Array.from(byId("recipe-ingredient-rows").querySelectorAll(".recipe-ingredient-row"));
      const ingredients = new Map();
      rows.forEach(function (row) {
        const ingredientId = row.querySelector(".recipe-ingredient-select").value;
        const quantity = Number(row.querySelector(".recipe-quantity-input").value);
        if (!ingredientId) throw new Error("Selecciona un producto para cada ingrediente.");
        if (!Number.isFinite(quantity) || quantity <= 0) throw new Error("La cantidad por porción debe ser mayor que cero.");
        ingredients.set(ingredientId, (ingredients.get(ingredientId) || 0) + quantity);
      });
      const result = await state.client.rpc("save_dish_recipe", {
        p_dish_id: dishId,
        p_sale_price_ves: Number(byId("recipe-price-ves").value),
        p_sale_price_usd: Number(byId("recipe-price-usd").value),
        p_items: Array.from(ingredients, function (entry) {
          return { ingredient_id: entry[0], quantity_per_serving: entry[1] };
        })
      });
      if (result.error) throw result.error;
      state.recipeEditorDishId = null;
      return "Receta y precios de venta guardados correctamente.";
    });

    bindForm("purchase-form", async function () {
      if (!state.purchaseItems.length) throw new Error("Agrega al menos un platillo a la compra.");
      const amountPaid = Number(byId("purchase-amount").value);
      if (!Number.isFinite(amountPaid) || amountPaid <= 0) throw new Error("El monto pagado debe ser mayor que cero.");
      const result = await state.client.rpc("record_customer_purchase", {
        p_amount_paid: amountPaid,
        p_currency: byId("purchase-currency").value,
        p_payment_method: byId("purchase-payment").value,
        p_items: state.purchaseItems.map(function (item) {
          return { dish_id: item.dishId, servings: item.servings };
        })
      });
      if (result.error) throw result.error;
      const itemCount = state.purchaseItems.length;
      state.purchaseItems = [];
      renderPurchaseItems();
      return "Compra del cliente registrada (" + itemCount + (itemCount === 1 ? " platillo)." : " platillos).");
    });

    if (document.body.getAttribute("data-page") === "ingresos") {
      try {
        await loadFinanceData();
      } catch (error) {
        showMessage("No se pudieron cargar los ingresos y egresos: " + error.message +
          " Ejecuta sql/07-compras-clientes.sql y sql/08-egresos-reposicion.sql en Supabase.", "error");
      }
    }
  }

  start();
}());
