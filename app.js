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
