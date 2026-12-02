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
  const state = { client: null, user: null, ingredients: [], dishes: [], recipes: [], lots: [], movements: [], chart: null, theme: "light" };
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

  function renderAll() {
    renderSummary();
    renderCategoryList();
    renderInventory();
    renderChart();
    renderSelects();
    renderMovements();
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
  }

  function renderCategoryList() {
    const container = byId("category-list");
    if (!container) return;
    const counts = Object.keys(CATEGORY_LABELS).map(function (key) {
      return { label: CATEGORY_LABELS[key], count: state.ingredients.filter(function (item) { return item.category === key; }).length };
    });
    const max = Math.max(1, ...counts.map(function (entry) { return entry.count; }));
    container.innerHTML = counts.map(function (entry) {
      return '<div class="category-row"><span>' + entry.label + '</span><div class="category-track"><div class="category-fill" style="width:' + Math.round((entry.count / max) * 100) + '%"></div></div><span class="category-count">' + entry.count + '</span></div>';
    }).join("");
  }

  function renderInventory() {
    const body = byId("inventory-body");
    if (!body) return;
    const search = byId("inventory-search");
    const filter = byId("category-filter");
    const query = search ? search.value.trim().toLocaleLowerCase("es") : "";
    const category = filter ? filter.value : "";
    const filtered = state.ingredients.filter(function (item) {
      return item.name.toLocaleLowerCase("es").includes(query) && (!category || category === item.category);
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
      const expiryLabel = expiry ? formatDate(expiry.date) : "Sin registrar";
      const expiryClass = expiry && expiry.days <= 7 ? "expiry-dot" : "";
      return '<tr><td><div class="product-name"><span class="product-avatar">' + (CATEGORY_EMOJI[item.category] || "🍽️") + '</span>' + escapeHtml(item.name) + '</div></td>' +
        '<td><span class="category-pill">' + escapeHtml(CATEGORY_LABELS[item.category] || "Otros") + '</span></td>' +
        '<td><strong>' + formatQuantity(item.on_hand) + '</strong> ' + escapeHtml(item.unit) + '</td>' +
        '<td><div class="stock-level"><div class="stock-track"><div class="stock-fill stock-' + info.status + '" style="width:' + progress + '%"></div></div><span class="stock-text stock-' + info.status + '">' + info.label + ' · ' + Math.round(info.percent) + '%</span></div></td>' +
        '<td><div class="expiry-cell ' + (expiry ? "" : "expiry-muted") + '">' + (expiryClass ? '<span class="' + expiryClass + '" aria-label="Caduca pronto"></span>' : "") + '<span>' + escapeHtml(expiryLabel) + (expiry && expiry.days < 0 ? " · vencido" : "") + '</span></div></td></tr>';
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
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: function (context) { return context.raw + "% del stock ideal"; } } } },
        scales: {
          x: { min: 0, max: 100, grid: { color: darkMode ? "#403832" : "#f1ece7" }, ticks: { callback: function (value) { return value + "%"; }, color: darkMode ? "#b6a99e" : "#9b9088", font: { size: 9 } } },
          y: { grid: { display: false }, ticks: { color: darkMode ? "#ddd0c5" : "#685d55", font: { size: 10 } } }
        }
      }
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
    ["stock-product", "recipe-ingredient"].forEach(function (id) {
      const select = byId(id);
      if (!select) return;
      select.innerHTML = optionMarkup("", "Selecciona un producto") + state.ingredients.map(function (item) {
        return optionMarkup(item.id, item.name + " (" + item.unit + ")");
      }).join("");
    });
    const dishOptions = optionMarkup("", "Selecciona un platillo") + state.dishes.map(function (dish) { return optionMarkup(dish.id, dish.name); }).join("");
    ["recipe-dish", "sale-dish"].forEach(function (id) {
      const select = byId(id);
      if (select) select.innerHTML = dishOptions;
    });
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
      return '<tr><td><span class="movement-tag ' + (isSale ? "sale" : "") + '">' + (isSale ? "Venta" : "Compra") + '</span></td>' +
        '<td>' + escapeHtml(movement.ingredients ? movement.ingredients.name : "Producto") + '</td>' +
        '<td>' + (isSale ? "−" : "+") + formatQuantity(Math.abs(movement.quantity)) + ' ' + escapeHtml(movement.ingredients ? movement.ingredients.unit : "") + '</td>' +
        '<td>' + escapeHtml(movement.notes || "—") + '</td><td>' + escapeHtml(date) + '</td></tr>';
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

  function bindForm(formId, action) {
    const form = byId(formId);
    if (!form) return;
    const button = form.querySelector('button[type="submit"]');
    const originalButtonText = button.textContent;
    form.addEventListener("submit", async function (event) {
      event.preventDefault();
      button.disabled = true;
      button.textContent = "Guardando...";
      try {
        const successMessage = await action();
        form.reset();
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
        const message = error.code === "PGRST202" || /could not find the function/i.test(details)
          ? "Supabase no encuentra la función para agregar productos. Ejecuta sql/06-funcion-nuevo-producto.sql y vuelve a cargar la página."
          : details;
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
    openButton.addEventListener("click", function () {
      const message = byId("stock-form-message");
      if (message) message.classList.add("hidden");
      dialog.showModal();
    });
    closeButton.addEventListener("click", function () { dialog.close(); });
    dialog.addEventListener("click", function (event) {
      if (event.target === dialog) dialog.close();
    });
  }

  function bindProductDialog() {
    const dialog = byId("product-dialog");
    const openButton = byId("open-product-dialog");
    const closeButton = byId("close-product-dialog");
    if (!dialog || !openButton || !closeButton) return;
    openButton.addEventListener("click", function () {
      const message = byId("product-form-message");
      if (message) message.classList.add("hidden");
      dialog.showModal();
    });
    closeButton.addEventListener("click", function () { dialog.close(); });
    dialog.addEventListener("click", function (event) {
      if (event.target === dialog) dialog.close();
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
    byId("user-email").textContent = state.user.email || "Cuenta";
    byId("user-avatar").textContent = (state.user.email || "C").charAt(0).toUpperCase();
    byId("today-label").textContent = new Date().toLocaleDateString("es", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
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
    byId("signout-button").addEventListener("click", async function () {
      const result = await state.client.auth.signOut();
      if (result.error) showMessage(result.error.message, "error");
      else window.location.replace("login.html");
    });
    bindRestockDialog();
    bindProductDialog();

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
        p_expires_at: expirationDate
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
        p_expires_at: byId("stock-expiry").value || null
      });
      if (result.error) throw result.error;
      return "Compra registrada y existencias actualizadas.";
    });

    bindForm("dish-form", async function () {
      const result = await state.client.from("dishes").insert({ name: byId("dish-name").value.trim() });
      if (result.error) throw result.error;
      return "Platillo creado. Ahora agrega los ingredientes de su receta.";
    });

    bindForm("recipe-form", async function () {
      const result = await state.client.from("recipe_items").upsert({
        dish_id: byId("recipe-dish").value,
        ingredient_id: byId("recipe-ingredient").value,
        quantity_per_serving: Number(byId("recipe-quantity").value)
      }, { onConflict: "dish_id,ingredient_id" });
      if (result.error) throw result.error;
      return "Ingrediente guardado en la receta.";
    });

    bindForm("sale-form", async function () {
      const result = await state.client.rpc("record_dish_sale", {
        p_dish_id: byId("sale-dish").value,
        p_servings: Number(byId("sale-servings").value)
      });
      if (result.error) throw result.error;
      return "Venta registrada. El inventario se descontó según la receta.";
    });
  }

  start();
}());
