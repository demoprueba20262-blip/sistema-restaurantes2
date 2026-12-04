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

