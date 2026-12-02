(function () {
  const config = window.SUPABASE_CONFIG || {};
  const message = document.getElementById("login-message");
  const loginForm = document.getElementById("login-form");
  const loginButton = document.getElementById("login-button");
  const signupButton = document.getElementById("signup-button");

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

  signupButton.addEventListener("click", async function () {
    const email = document.getElementById("email").value.trim();
    const password = document.getElementById("password").value;
    if (!email || password.length < 6) {
      showMessage("Escribe tu correo y una contraseña de al menos 6 caracteres para crear la cuenta.", "error");
      return;
    }
    signupButton.disabled = true;
    const result = await client.auth.signUp({ email: email, password: password });
    signupButton.disabled = false;
    if (result.error) {
      showMessage(result.error.message, "error");
      return;
    }
    if (result.data.session) {
      window.location.replace("resumen.html");
      return;
    }
    showMessage("Cuenta creada. Revisa tu correo para confirmar el registro y luego inicia sesión.", "success");
  });
}());
