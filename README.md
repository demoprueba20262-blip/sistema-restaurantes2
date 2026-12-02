# Brasa — inventario para restaurantes

Aplicación web estática con páginas independientes, Supabase Auth y almacenamiento protegido por Row Level Security.

## Páginas

- `login.html`: iniciar sesión o crear cuenta.
- `resumen.html`: alertas, top 5, categorías y movimientos recientes.
- `inventario.html`: existencias, niveles de stock, caducidades y formulario para agregar productos.
- `movimientos.html`: registro de compras con caducidad e historial de entradas/salidas.
- `ingresos.html`: resumen financiero, gráficos mensuales y operaciones recientes.
- `recetas.html`: crear platillos, definir recetas por porción y descontar stock al registrar ventas.
- `index.html`: redirige al resumen.

Los estilos compartidos están en `styles.css` y la lógica común en `app.js`.

## Configuración de Supabase

En Supabase, abre **SQL Editor** y ejecuta estos archivos **uno por uno y en este orden**. Copia el contenido completo del archivo, pégalo en una consulta nueva y pulsa **Run** antes de continuar:

1. `sql/01-tablas.sql` — crea las tablas de ingredientes, platillos, recetas, lotes y movimientos.
2. `sql/02-seguridad.sql` — configura los índices, permisos y seguridad de datos por usuario (RLS).
3. `sql/03-funcion-compras.sql` — registra compras, incrementa existencias y guarda la caducidad del lote.
4. `sql/04-funcion-ventas.sql` — descuenta los ingredientes de la receta al registrar ventas.
5. `sql/05-preferencias-tema.sql` — habilita el modo claro/oscuro y guarda la preferencia por cuenta. Si ya configuraste los primeros cuatro, ejecuta este archivo también.
6. `sql/06-funcion-nuevo-producto.sql` — permite crear productos con stock inicial y fecha de caducidad en una sola operación.
7. `sql/07-compras-clientes.sql` — guarda compras de clientes con varios platillos, monto, moneda y método de pago; descuenta los ingredientes según sus recetas.
8. `sql/08-egresos-reposicion.sql` — registra el monto y método de pago de cada reposición y habilita los egresos del panel financiero.
9. `sql/09-recetas-y-precios.sql` — permite guardar varios ingredientes por receta y los precios de venta por porción en Bs. y USD.

Después, en **Project Settings → API**, copia la URL del proyecto y la clave pública (`anon` o `publishable`) en `supabase-config.js`. Nunca uses la clave `service_role` en el navegador.

En **Authentication → URL Configuration**, configura como URL del sitio la dirección de despliegue. Añade también `login.html`, `resumen.html`, `inventario.html`, `movimientos.html`, `ingresos.html` y `recetas.html` a las URLs permitidas si Supabase te las solicita.

Publica la carpeta raíz del proyecto en Vercel como un proyecto estático. No se requiere backend propio ni variables secretas en Vercel.

Vercel agrega tres encabezados HTTP de seguridad desde `vercel.json`: `X-Content-Type-Options: nosniff` evita que el navegador interprete archivos con un tipo distinto al declarado; `Referrer-Policy: strict-origin-when-cross-origin` limita la información de referencia enviada a otros sitios; y `X-Frame-Options: SAMEORIGIN` impide que otros sitios inserten la aplicación en un marco, sin bloquear marcos del mismo origen.

## Uso

1. Abre `login.html`, crea una cuenta e inicia sesión. Si está habilitada la confirmación de correo, confirma el mensaje recibido.
2. En `inventario.html`, registra cada ingrediente con su proveedor opcional, categoría, unidad, stock ideal, cantidad inicial opcional y la caducidad de ese lote. El proveedor también aparece en la lista del inventario y se puede encontrar con el buscador.
3. Usa **Reponer inventario** en el resumen o inventario para abrir el formulario rápido de compra; también puedes registrar compras desde `movimientos.html`. Cada compra crea un lote independiente con su fecha de caducidad.
4. Usa **Agregar producto** al lado del botón de reposición para abrir el formulario de nuevo ingrediente. Puedes guardar el nombre del proveedor, cantidad inicial y fecha de caducidad desde esa ventana.
5. En `recetas.html`, registra un platillo, selecciona varios ingredientes y define la cantidad de cada uno por porción; también guarda el precio de venta por porción en Bs. y USD. Al guardar la receta se reemplazan sus ingredientes anteriores. Usa **Registrar compra** desde Resumen, Inventario o Recetas para registrar varios platillos y porciones; el monto se calcula con los precios del menú según la moneda elegida y puedes ajustarlo si hubo un descuento. El stock se descuenta automáticamente, consumiendo primero los lotes con caducidad más próxima.
6. En `ingresos.html`, consulta ingresos por ventas, egresos por reposición, balances por moneda, gráficos de los últimos seis meses e historial reciente.
7. Consulta el panel `resumen.html` para ver las alertas de stock, la gráfica de los cinco productos que requieren más atención y los lotes que vencen en siete días o menos.

Los niveles amarillo y rojo se calculan respecto al stock ideal configurado para cada ingrediente. Las cantidades se expresan en la unidad registrada del producto.

Si ya configuraste Supabase, vuelve a ejecutar `sql/06-funcion-nuevo-producto.sql` para agregar el campo del proveedor y actualizar la función de creación de productos.

Si ya configuraste Supabase, ejecuta `sql/09-recetas-y-precios.sql` para habilitar los precios por platillo y el guardado de recetas con varios ingredientes. Los platillos existentes no tienen precios asignados; selecciónalos en `recetas.html`, agrega sus precios y guarda su receta.

La barra superior consulta la tasa oficial USD/bolívar de DolarApi (fuente oficial BCV) y vuelve a comprobarla cada cinco minutos. Si la fuente no está disponible, conserva el último valor recibido y muestra el estado de conexión.

El botón de apariencia en la barra superior alterna entre modo claro y oscuro. La selección se guarda en Supabase por usuario, no en el almacenamiento local del navegador.

Los egresos solo incluyen reposiciones registradas después de ejecutar el SQL 08 y capturar su costo. Las operaciones antiguas no contienen monto y no se convierten entre Bs. y USD.
