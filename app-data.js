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

