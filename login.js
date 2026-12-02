(function () {
  const config = window.SUPABASE_CONFIG || {};
  const message = document.getElementById("login-message");
  const loginForm = document.getElementById("login-form");
  const loginButton = document.getElementById("login-button");
  const themeToggle = document.getElementById("login-theme-toggle");
  const themeIcon = document.getElementById("login-theme-icon");
  const themeLabel = document.getElementById("login-theme-label");

  function applyTheme(theme) {
    const isDark = theme === "dark";
    document.documentElement.dataset.theme = isDark ? "dark" : "light";
    themeToggle.setAttribute("aria-label", "Cambiar al modo " + (isDark ? "claro" : "oscuro"));
    themeToggle.title = "Cambiar al modo " + (isDark ? "claro" : "oscuro");
    themeIcon.textContent = isDark ? "☀" : "☾";
    themeLabel.textContent = isDark ? "Claro" : "Oscuro";
  }

  applyTheme("light");
  themeToggle.addEventListener("click", function () {
    applyTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark");
  });

  function showMessage(text, kind) {
    message.textContent = text;
    message.className = "notice " + (kind || "");
  }

  function getClient() {
    if (!window.supabase || !config.url || !config.anonKey ||
        config.url.indexOf("TU-PROYECTO") !== -1 || config.anonKey.indexOf("TU_CLAVE") !== -1) {
      showMessage("Configura la URL y la clave pública de Supabase en supabase-config.js para conectar la aplicación.", "error");
      return null;
    }
    return window.supabase.createClient(config.url, config.anonKey);
  }

  const client = getClient();
  if (!client) return;

  client.auth.getSession().then(function (result) {
    if (result.data.session) window.location.replace("resumen.html");
  });

  loginForm.addEventListener("submit", async function (event) {
    event.preventDefault();
    loginButton.disabled = true;
    showMessage("Verificando tus datos...", "");
    const result = await client.auth.signInWithPassword({
      email: document.getElementById("email").value.trim(),
      password: document.getElementById("password").value
    });
    loginButton.disabled = false;
    if (result.error) {
      showMessage(result.error.message, "error");
      return;
    }
    window.location.replace("resumen.html");
  });

}());
