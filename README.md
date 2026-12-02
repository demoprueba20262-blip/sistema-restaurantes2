# Brasa — inventario para restaurantes

Aplicación web estática con archivos HTML, CSS y JavaScript separados. Supabase Auth protege el panel; los ingredientes, recetas, existencias, lotes y movimientos se guardan en Supabase con políticas Row Level Security. Las compras y ventas se aplican mediante funciones SQL transaccionales.

## Configuración

1. Crea un proyecto en Supabase.
2. En **SQL Editor**, ejecuta el contenido de `supabase.sql`.
3. En **Project Settings → API**, copia la URL del proyecto y la clave pública (`anon` o `publishable`) en `supabase-config.js`.
   - Esta clave es pública y está protegida por RLS. Nunca uses la clave `service_role` en el navegador.
4. En **Authentication → URL Configuration**, configura como URL del sitio la dirección de despliegue (por ejemplo, la URL de Vercel). Añade también `login.html` e `index.html` a las URLs de redirección permitidas.
5. Publica el directorio raíz del proyecto en Vercel como un proyecto estático. No se requiere backend propio ni variables secretas en Vercel.
6. Abre `login.html`, crea una cuenta e inicia sesión. Si Supabase tiene habilitada la confirmación de correo, confirma el mensaje recibido antes de acceder.

## Uso

- **Agregar producto:** define categoría, unidad, stock ideal y los porcentajes de alerta. Verde indica más que el porcentaje amarillo; amarillo indica observación y rojo indica nivel crítico.
- **Registrar compra:** añade cantidad y fecha de caducidad opcional. Cada entrega crea un lote independiente.
- **Crear platillo y receta:** registra el platillo y asocia cada materia prima con su cantidad por porción.
- **Registrar venta:** el sistema valida el stock, descuenta lo requerido por la receta y consume primero los lotes con caducidad más cercana.
- **Alertas:** el panel muestra el top 5 de productos amarillos/rojos y marca con un punto rojo los productos con lotes que vencen en siete días o menos (incluidos los vencidos).

Los umbrales de alerta se calculan como porcentaje del stock ideal configurado por producto. Las cantidades se expresan en la unidad registrada para cada ingrediente.
